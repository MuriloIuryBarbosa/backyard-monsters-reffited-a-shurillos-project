# Central de infraestrutura

O launcher WinForms e o painel web abrem **Administração → Infraestrutura**. Ambos usam o cookie de sessão de `/account`, com validação no Koa e autorização para o papel `moderator` com `can_manage_roles`. A API de produção exige HTTPS, aplica 60 consultas por minuto por conta e registra operação, conta e resultado da autorização. A coleta é opcional e usa as mesmas rotas HTTPS do jogo. A coordenação da implantação está na [issue do portfolio-core](https://github.com/MuriloIuryBarbosa/portfolio-core/issues/1).

```mermaid
flowchart LR
  Client[Launcher ou painel web] -->|HTTPS e sessão| API[Koa /account/moderation/infrastructure]
  Host[Coletor Linux sem privilégios] -->|Snapshots AES-GCM| Share[Diretórios isolados no host]
  Restricted[Coletor privilegiado opcional] -->|Snapshots AES-GCM| Share
  Share -->|Montagem somente leitura| API
  API --> DB[(PostgreSQL do jogo)]
```

## Coleta e permissões

Os serviços fazem consultas fixas, sem entrada de usuários da API. O Bun agrupa as consultas por fonte, usa caminhos absolutos, argumentos sem shell, saída limitada, timeouts e frequência mínima configurável. As unidades systemd limitam memória, CPU e famílias de sockets. O coletor comum usa a conta `bymr-infra`. O coletor restrito roda com UID 0 para ler a configuração SSH, os eventos do journal e audit, o estado de filtragem, o socket local do Docker e os metadados de backups em diretórios protegidos. A única saída gravável permitida para ele é o diretório de snapshots restritos. O container web recebe snapshots e chave por montagem de leitura. O socket Docker e o journal ficam no host.

| Fonte | Dados | Intervalo padrão |
| --- | --- | ---: |
| `/proc/stat`, `/proc/meminfo`, `/proc/loadavg`, `ps` | CPU total e por núcleo, steal, I/O wait, carga, RAM efetiva por `MemAvailable`, swap e maiores processos | 15 s |
| `/proc/net/dev`, `/sys/class/net`, `ip`, `ss` | Interfaces, endereços, rotas, taxas, conexões TCP e portas em escuta | 30 s |
| Docker CLI local | Inspeção de campos autorizados, stats e agrupamento pelas labels do Compose | 30 s |
| `mountinfo`, `statfs`, `lsblk` | Dispositivos, montagens locais, ocupação e inodes. Montagens overlay são excluídas | 60 s |
| systemd, `sshd -T`, Firewalld, nftables, Fail2ban, SELinux, journal e audit | Serviços, timers, configuração SSH, segurança e eventos estruturados | 60 s |
| Docker CLI local | Eventos sanitizados de até oito containers por rodada | 60 s |
| Docker CLI local | Imagens, volumes, redes, cache e espaço recuperável reportado pelo Docker | 5 min |
| `du -sx`, fontes de backup | Diretórios explicitamente configurados e metadados dos backups | 15 min |
| RPM | Pacotes instalados | 24 h |

Cada fonte grava atomicamente o último snapshot válido e um registro separado de falha. O backend verifica tamanho, integridade, nome da fonte, esquema e horário. Dados passam a desatualizados após três intervalos ou quando há falha de coleta. Nenhuma credencial, variável do container, chave privada ou linha de log original faz parte do contrato. O journal e o Docker fornecem o horário, origem, severidade e uma descrição de um conjunto fechado de eventos. A busca e a exportação em JSON operam sobre essas descrições e os metadados sanitizados.

## API

Todos os caminhos abaixo são `GET` sob `/account/moderation/infrastructure/` e retornam `Cache-Control: no-store`. `status` pode ser `ok`, `partial`, `stale` ou `unavailable`. `collectedAt` é a coleta mais recente das fontes da função. `collectorAt` e `collectorStatus` indicam a última comunicação com o coletor comum. `sources` lista `id`, `name`, `status`, `collectedAt` e `error` por fonte. `updated` indica existência de uma fonte atual. `errors` e `unavailable` enumeram falhas e fontes ausentes. Campos de dados podem ser `null`.

| Caminhos | `data` |
| --- | --- |
| `overview`, `system`, `resources`, `cpu`, `memory`, `storage`, `network`, `docker`, `docker/projects`, `docker/containers`, `services`, `security`, `backups`, `diagnostics`, `health`, `alerts`, `inventory` | `title`, `notes`, `cards` (`label`, `value`, `status` e `percent` opcional) e `tables` (`title`, `columns`, `rows` e `rowIds` opcional) |
| `docker/containers/:id` | Detalhe do container identificado pelo ID hexadecimal completo |
| `metrics/history` | `from`, `to`, `series`, `seconds`, `points` com horário, série, média, mínimo, máximo e quantidade. Aceita `period=15m`/`1h`/`24h`/`7d`/`30d`, `from`/`to` em ISO UTC e até oito nomes de série em `series` |
| `logs`, `docker/containers/:id/logs` | `from`, `to`, `page`, `hasMore` e `rows` com horário, fonte, container, severidade, classificação e descrição. Filtros `from`, `to`, `source`, `container`, `level`, `search`, `page`, `pageSize`. Máximo de sete dias, 100 linhas por página e 200 páginas |

A ausência de sessão resulta em 401. Falha de permissão resulta em 403. Um filtro inválido resulta em 400. IDs de containers ausentes resultam em 404. A interface indica dados ausentes e preserva a última resposta no caso de falha de transporte.

## Diagnóstico, histórico e retenção

A CPU, a RAM efetiva, o disco e os inodes usam inicialmente 75% para atenção e 90% para crítico. Swap usa 50% e 80%. Os alertas exigem três minutos de observação consistente e, para percentuais, recuperam abaixo do limite de atenção com margem de cinco pontos percentuais. O diagnóstico imediato mostra a evidência atual. O alerta mantém o horário de detecção e registra resolução. A disponibilidade do projeto reflete estado e health checks de seus containers. Um init identificado, encerrado com código zero, conta como tarefa concluída.

O índice avalia cada regra disponível em 100 (normal), 50 (atenção) ou 0 (crítico), considera alertas ativos e usa a média por categoria. Os pesos iniciais são desempenho 20, disponibilidade 20, segurança 25, armazenamento 10, backups 15 e estabilidade 10. O peso de cada categoria é multiplicado pela sua fração de regras com evidência. A soma dos pesos cobertos dividida pelo total dos pesos é a cobertura. O índice é a média ponderada dos pontos pelas parcelas cobertas. Abaixo de 50% de cobertura, o índice fica indisponível. As faixas são excelente (90–100), saudável (75–89), atenção (60–74), risco elevado (40–59) e crítico (0–39).

O PostgreSQL registra amostras em intervalos de 15 segundos. Cada inserção agrega a janela de uma hora na mesma instrução, com deduplicação por série e horário. Mantém 48 horas de amostras, 32 dias de agregados e alertas resolvidos e sete dias de eventos. Alertas ativos permanecem até recuperação. Retenção roda por hora. A série `host.collector` acompanha a disponibilidade da coleta observada pelo servidor. Uma interrupção do próprio servidor cria lacuna no histórico. Existem séries de CPU, carga, memória, swap, ocupação, inodes, rede, disponibilidade dos projetos, segurança, saúde e recursos e reinicializações de containers.

## Configuração

| Variáveis | Onde e para quê |
| --- | --- |
| `INFRA_SNAPSHOT_DIR`, `INFRA_KEY_FILE` | Backend. O override do Compose configura os caminhos montados |
| `INFRA_OUTPUT_DIR`, `INFRA_KEY_FILE` | Coletor. As unidades systemd configuram o destino e usam `LoadCredential` |
| `INFRA_READ_GID`, `INFRA_HOST_SNAPSHOT_DIR`, `INFRA_HOST_KEY_FILE`, `INFRA_SERVER_ENV_FILE` | Compose. Configure o GID do grupo de leitura. Caminhos padrão em `/var/lib/bymr-infrastructure` e `/etc/bymr-infrastructure` |
| `INFRA_INTERVAL_<FONTE>` | Coloque o mesmo valor no ambiente do backend e do coletor correspondente quando aumentar o intervalo entre observações em segundos. Chaves como `INFRA_INTERVAL_RESOURCES`, `INFRA_INTERVAL_DOCKERINVENTORY` e `INFRA_INTERVAL_CONTAINEREVENTS` |
| `INFRA_<CPU, RAM, DISK, SWAP, INODES>_<WARNING, CRITICAL>` | Limites percentuais no arquivo da API. Exemplo `INFRA_CPU_WARNING=75` |
| `INFRA_ALERT_PERSIST_SECONDS`, `INFRA_DISK_GROWTH_POINTS`, `INFRA_SSH_FAILURES_WARNING`, `INFRA_UNUSED_IMAGES_WARNING` | API. Persistência do alerta, aumento de disco em 24 h, falhas SSH na janela de uma hora e imagens sem associação |
| `INFRA_WEIGHT_<CATEGORIA>` | API. Chaves em inglês em maiúsculas `PERFORMANCE`, `AVAILABILITY`, `SECURITY`, `STORAGE`, `BACKUPS` e `STABILITY` |
| `INFRA_DU_PATHS` | Coletor comum. Lista de até seis diretórios absolutos separados por vírgulas |
| `INFRA_BACKUP_CONFIG` | Coletor restrito. Arquivo JSON de origem e evidências de backups |

### Evidências de backup

O arquivo da configuração é legível pelo coletor restrito e administrado pelo operador de backups. `locations` aceita entradas com `name`, `path`, `project` e `intervalHours`. O intervalo pode ficar nulo para fontes sem agenda conhecida. Cada fonte aponta para um diretório dedicado ao backup. Arquivos com extensões de backup têm tamanho e horário consultados individualmente. `evidence` é opcional e associa `location`, `file`, `modified` (UTC ISO) e `bytes` a `integrityAt`, `externalAt` e `restoreAt`. Essas datas registram verificações do fluxo de backup, como validação de integridade, cópia externa e teste de restauração. Mudança no horário ou tamanho do arquivo invalida essas evidências. A UI mostra o identificador da fonte. O caminho absoluto fica na configuração do host.

## Instalação em homologação

Use uma revisão identificada do repositório. Compile o coletor da pasta `server` usando Bun da mesma versão major/minor do servidor. O arquivo resultante inclui o código e suas dependências JavaScript. Instale o binário Bun Linux e o bundle como arquivos administrados por root.

```sh
bun install --frozen-lockfile
bun build src/services/infrastructure/collector.ts --target=bun --outfile=/tmp/bymr-infrastructure-collector.js
groupadd --system bymr-infra-data
useradd --system --gid bymr-infra-data --shell /sbin/nologin --no-create-home bymr-infra
install -d -m 0755 /opt/bymr-infrastructure
install -d -m 0750 -g bymr-infra-data /etc/bymr-infrastructure /var/lib/bymr-infrastructure
install -d -m 2750 -o bymr-infra -g bymr-infra-data /var/lib/bymr-infrastructure/host
install -d -m 2750 -o root -g bymr-infra-data /var/lib/bymr-infrastructure/restricted
umask 027
openssl rand -hex 32 > /etc/bymr-infrastructure/key
chgrp bymr-infra-data /etc/bymr-infrastructure/key
chmod 0640 /etc/bymr-infrastructure/key
install -m 0755 /caminho/do/bun-linux /opt/bymr-infrastructure/bun
install -m 0644 /tmp/bymr-infrastructure-collector.js /opt/bymr-infrastructure/collector.js
install -m 0644 deploy/infrastructure/bymr-infra-host.service /etc/systemd/system/
install -m 0644 deploy/infrastructure/bymr-infra-restricted.service /etc/systemd/system/
systemctl daemon-reload
systemctl start bymr-infra-host.service bymr-infra-restricted.service
```

Substitua o caminho do executável Bun pelo binário Linux validado. `groupadd`, `useradd` e a geração de chave são passos da primeira instalação. Para atualizar, preserve a chave e os snapshots. Instale o novo bundle atomicamente e reinicie as unidades da central. Use uma instalação própria para uma VPS de homologação. Quando a homologação estiver na mesma VPS, limite o acesso às contas administrativas autorizadas a ver essa infraestrutura compartilhada. Após validar, habilite as unidades na inicialização com `systemctl enable`.

Aponte `INFRA_READ_GID` ao GID retornado por `getent group bymr-infra-data`. Adicione `-f docker-compose.infrastructure.yml` depois do Compose de entrada da implantação. Na VPS de Shurillo, mantenha o Compose de entrada existente apontando para o proxy do core. Preserve e valide a imagem anterior antes da atualização. A migração é aditiva e deve ser executada com a imagem candidata do aplicativo antes do upgrade de `web`. Confira que o backup PostgreSQL está disponível.

```sh
docker compose --env-file .env.production -f docker-compose.production.yml -f docker-compose.infrastructure.yml config --quiet
docker compose --env-file .env.production -f docker-compose.production.yml -f docker-compose.infrastructure.yml run --rm --no-deps web bun run migration:up
docker compose --env-file .env.production -f docker-compose.production.yml -f docker-compose.infrastructure.yml up -d --no-deps --wait web
```

Informe `BYMR_IMAGE` com a imagem candidata e use `--no-build` ao ativar uma imagem já validada. Teste `/connection`, o painel, a API da central com e sem permissão, o fluxo web do chat, a recuperação de senha, os downloads do launcher e as rotas do portfólio. Confira a carga com `systemctl show bymr-infra-host bymr-infra-restricted -p MemoryCurrent -p CPUUsageNSec` e compare com os containers do jogo em homologação. Confirme que a navegação entra na central a partir das duas interfaces e que logout interrompe a atualização automática.

## Rollback

Use a imagem anterior preservada em `BYMR_IMAGE` e execute o Compose de entrada sem o override, atualizando apenas `web` com `up -d --no-build --no-deps --wait web`. O banco e o proxy continuam no stack existente. Pare e desabilite `bymr-infra-host.service` e `bymr-infra-restricted.service` se retirar a coleta. As tabelas aditivas podem permanecer para preservar o histórico. A migração `down` remove esse histórico e deve ser usada somente após uma decisão explícita de descarte.

## Limites da observação

- Os sockets locais e bindings Docker indicam interfaces configuradas. A acessibilidade externa depende da filtragem do host, regras do provedor e caminhos de rede.
- `sshd -T` representa a configuração global, com possíveis diferenças sob blocos `Match`. O nome de processos responsáveis por portas depende das permissões do coletor. Eventos podem existir apenas em arquivos de log próprios de cada serviço.
- Journald, Docker e audit fornecem amostras recentes limitadas. O painel mostra a classificação sanitizada, sem oferecer um leitor de mensagens brutas. Serviços históricos aparecem nos eventos, e o systemd fornece o estado atual.
- A descoberta de backups precisa de fontes autorizadas. Validação, cópia externa e restauração dependem de evidência registrada pelo fluxo de backup.
- Imagens de rollback são identificadas pelo prefixo `rollback`. Limites de inventário e coleta protegem a VPS. As taxas de rede agregam interfaces não loopback e podem incluir tráfego em bridges e interfaces virtuais. O detalhe por interface mostra os contadores individuais.

## Testes

`bun run typecheck` valida o servidor. `bun test` cobre o contrato de snapshots, integridade, indisponibilidade, sanitização, diagnósticos, acesso HTTP e o restante do projeto. `bun test ./tests/infrastructure.integration.ts` valida as consultas e a migração em um PostgreSQL de teste com permissão para criar um banco descartável. O instalador WinForms é produzido pelo workflow de release. As verificações de implantação, a imagem candidata, o consumo medido e o estado final ficam no acompanhamento do `portfolio-core`.
