<p align="center">
  <img width="90%" src="./server/public/assets/popups/outpost-takeover.png">
</p>

<br>

![Bun](https://img.shields.io/badge/Bun-%23000000.svg?style=for-the-badge&logo=bun&logoColor=white)
![TypeScript](https://img.shields.io/badge/typescript-%23007ACC.svg?style=for-the-badge&logo=typescript&logoColor=white)
![Redis](https://img.shields.io/badge/redis-%23DD0031.svg?style=for-the-badge&logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/docker-%230db7ed.svg?style=for-the-badge&logo=docker&logoColor=white)
![Postgres](https://img.shields.io/badge/postgres-%23316192.svg?style=for-the-badge&logo=postgresql&logoColor=white)
![ActionScript](https://img.shields.io/badge/ActionScript-%23DD0031.svg?style=for-the-badge)

<br>

## 📖 About This Project
This repository is a complete digital preservation and restoration of Backyard Monsters, Kixeye’s 2010 Flash-based strategy game. It features a reconstructed client, decompiled from original game files, alongside a custom-built server component implemented through extensive reverse engineering efforts.
The ActionScript 3 client runs in the browser through the self-hosted Ruffle runtime or in the standalone Flash Player. The TypeScript backend uses Bun and Koa, with PostgreSQL managed through MikroORM and Redis for sessions and chat.
This project aims to keep a piece of gaming history alive and playable for future generations.

<br>

## Jogar pelo navegador

Abra [a página do jogo local](http://localhost:3001/play/) e entre com o e-mail e a senha da sua conta. No primeiro acesso de uma conta nova, use **Criar conta**, escolha o idioma e o servidor criará o quintal ao abrir o jogo. Para contas anteriores à preferência de idioma, o site começa em português. O idioma salvo em **Conta** entra em vigor na próxima abertura do jogo.

- **Jogar** fecha o painel do site e volta ao quintal.
- **Amigos** abre um painel sobre o jogo. Qualquer jogador pode buscar contas, enviar e responder a pedidos, cancelar pedidos enviados e remover amizades.
- **Conta** reúne idioma, recuperação de senha e saída. **Moderação** aparece para contas com essa permissão.
- **Nítida** é a qualidade padrão. O jogo ajusta a área ao monitor e compensa reduções no zoom do navegador para manter os textos e controles legíveis. Use **Desempenho** para reduzir a resolução de renderização em áreas grandes ou **Tela cheia** para ganhar espaço.

O cliente de desktop também pode ser usado para testes locais com `bin/bymr-local.swf`.

<br>

## Ligar o servidor local

Você precisa do Docker com Compose v2, do Bun e de um ambiente de compilação ActionScript com Java e Apache Flex SDK.

1. Abra a raiz do repositório no VS Code com a extensão **ActionScript & MXML** e selecione o Flex SDK no seletor de SDK da extensão. Em **Tasks: Run Task**, execute **compile-local**. A tarefa usa `asconfig.local.json` e gera `bin/bymr-local.swf`. [Guia de compilação ActionScript](https://github.com/bym-refitted/backyard-monsters-refitted/wiki/Client-Recompilation-Guide)

2. Com o Docker em execução, use o terminal na raiz do repositório.

   ```sh
   cd server
   bun install --frozen-lockfile
   bun run build
   bun run web:prepare
   ```

   O comando `bun run build` cria `server/.env` com uma chave de sessão aleatória no primeiro uso. Preserve o arquivo se já tiver um banco. Se a porta `5432` estiver ocupada pelo PostgreSQL do computador, configure `DB_HOST_PORT=15432` em `server/.env` antes de subir os contêineres.

3. Suba o servidor, o PostgreSQL e o Redis. O serviço `db-init` prepara o esquema e aplica as migrações. O estado `Exited (0)` para esse serviço indica que a preparação terminou.

   ```sh
   docker compose up -d --build
   docker compose ps -a
   ```

4. Abra [o jogo local](http://localhost:3001/play/). O chat local usa a porta `3010`. Se a página não abrir, consulte os logs.

   ```sh
   docker compose logs --tail=100 web db-init
   ```

Para ligar novamente, execute `docker compose up -d` em `server/`. Para parar os serviços mantendo o banco, use `docker compose stop`. Depois de alterar o ActionScript, execute novamente **compile-local**, `bun run web:prepare` e `docker compose up -d --build`.

No Beekeeper Studio, escolha PostgreSQL e conecte em `localhost`, usando a porta `DB_HOST_PORT` ou `5432` quando ela não estiver configurada. Use `DB_NAME`, `DB_USER` e `DB_PASSWORD` de `server/.env`. As tabelas do jogo ficam no esquema `bym`, incluindo `bym."user"` para contas e `bym.save` para quintais.

## Distribuição do launcher Windows

O launcher instala o cliente do jogo para o usuário do Windows. O login e o cadastro usam o servidor definido na compilação. Para compilar, instale o Bun, o Flex SDK, o Java e o `playerglobal` e use o PowerShell na raiz do repositório.

```powershell
$env:BYMR_PUBLIC_ORIGIN = 'https://jogo.exemplo.com'
bun client/launcher/windows/build-windows.mjs CAMINHO_FLEX CAMINHO_JAVA_EXE CAMINHO_PLAYERGLOBAL
```

A compilação grava o instalador `Quintal-dos-Monstros-Setup-vX.Y.Z.exe` e seu arquivo `.sha256` em `bin/launcher/`. O endereço configurado precisa ser acessível pelos jogadores e fica no instalador. Mantenha credenciais, cópias do banco e chaves da VPS fora do repositório.

### Versionamento

1. Prepare as alterações em uma branch. Antes de integrar à `main`, execute `bun run typecheck` e `bun test` em `server/` e verifique login e abertura do jogo no Windows.
2. Atualize `client/launcher/windows/version.txt`. Use `PATCH` para correções, `MINOR` para funcionalidades compatíveis e `MAJOR` para mudanças incompatíveis.
3. Gere o instalador da versão e valide seu SHA-256. Marque o commit da `main` com uma tag anotada `launcher-vX.Y.Z`.
4. Distribua o instalador e o SHA-256 correspondentes. Para publicar no GitHub Releases, use a mesma tag e anexe os dois arquivos. Mantenha a tag e os binários da versão publicada juntos para poder identificar e recuperar a versão anterior.

O chat no desktop depende de um endereço de chat acessível pelo Flash Player. Na configuração que encaminha o chat por `/play/chat`, o chat público funciona no navegador. As novas versões do instalador são distribuídas manualmente.

## Teste com o ZIP por HTTPS

O jogador extrai o ZIP, abre `Abrir-jogo.cmd` e entra ou cria uma conta no Flash. Nesta modalidade, o Cloudflare Quick Tunnel encaminha somente o HTTP do servidor de teste, sem encaminhar portas no roteador. O PostgreSQL e o Redis continuam na rede interna do Docker. O cadastro fica disponível, sujeito aos limites de requisições do servidor. O chat fica desativado nesta rodada.

1. Com o Docker Desktop aberto, use o PowerShell na raiz da branch `dev`. O arquivo ignorado `server/.env.dev-test` guarda as chaves do mesmo ambiente isolado usado no teste por VPN.

   ```powershell
   $compose = @('--env-file', 'server/.env.dev-test', '-f', 'server/docker-compose.dev-test.yml', '-f', 'server/docker-compose.dev-test-public.yml')
   docker compose @compose up -d --build --wait web tunnel
   docker compose @compose logs --no-color tunnel
   ```

2. Copie o endereço HTTPS `trycloudflare.com` exibido no log. Configure `DEV_ORIGIN` em `server/.env.dev-test` com esse endereço, sem a barra final. Atualize só o servidor e confira se `/connection` responde `OK` no endereço público.

   ```powershell
   docker compose @compose up -d --wait web
   ```

3. Compile com o Flex SDK e o `asconfigc.jar` da extensão **ActionScript & MXML**. O argumento opcional ao final recebe o caminho para `java.exe` quando o Java estiver fora do PATH.

   ```text
   bun server/src/scripts/build-dev-test-client.mjs URL_HTTPS CAMINHO_FLEX CAMINHO_ASCONFIGC_JAR
   ```

   O arquivo `bin/BackyardMonsters-teste-HTTPS-*.zip` serve para toda a rodada. O endereço é acessível pela Internet enquanto o túnel estiver ativo e muda quando um novo túnel é iniciado. Para encerrar o acesso público, execute `docker compose @compose stop tunnel`. Na próxima rodada, use o endereço novo para compilar e enviar outro ZIP. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

## Teste fechado com o cliente Flash

Use a branch `dev` para a rodada. O Compose de teste usa volumes próprios para PostgreSQL, Redis e a identidade Tailscale. O banco e o Redis ficam na rede interna do Docker. O acesso remoto passa por um contêiner Tailscale dedicado, com os três destinos declarados em `server/tailscale.dev-test.json`.

1. Crie `server/.env.dev-test` com valores aleatórios e diferentes para `DEV_DB_PASSWORD` e `DEV_SECRET_KEY`. Na raiz do repositório, suba a instância de teste.

   ```sh
   docker compose --env-file server/.env.dev-test -f server/docker-compose.dev-test.yml up -d --build --wait web
   ```

2. No primeiro uso, autorize o dispositivo `bymr-teste` pelo link exibido no segundo comando. Depois, obtenha o endereço IPv4 e pare o contêiner temporário.

   ```sh
   docker compose --env-file server/.env.dev-test -f server/docker-compose.dev-test.yml run --rm --no-deps -d --name bymr-dev-test-vpn-login --entrypoint tailscaled vpn --tun=userspace-networking --state=/var/lib/tailscale/tailscaled.state
   docker exec bymr-dev-test-vpn-login tailscale up --hostname=bymr-teste --accept-dns=false
   docker exec bymr-dev-test-vpn-login tailscale ip -4
   docker stop bymr-dev-test-vpn-login
   ```

   Acrescente `DEV_ORIGIN=http://IP_TAILSCALE:3001` e `DEV_CHAT_HOST=IP_TAILSCALE:3010` no arquivo de ambiente. Este comando também serve para ligar a instância nas próximas rodadas. [Configuração do Tailscale em Docker](https://tailscale.com/docs/features/containers/docker/docker-params)

   ```sh
   docker compose --env-file server/.env.dev-test -f server/docker-compose.dev-test.yml up -d --wait web vpn
   docker exec bymr-dev-test-vpn-1 tailscale serve status
   ```

3. Na administração do Tailscale, compartilhe o dispositivo `bymr-teste` com o convidado. Restrinja as permissões do convidado às portas TCP `3001` para o jogo, `3010` para o chat e `843` para a política de sockets do Flash. O convidado aceita o compartilhamento e entra no Tailscale antes de abrir o jogo. [Compartilhamento de dispositivos](https://tailscale.com/docs/features/sharing)

4. Gere o cliente com o mesmo IP. Use o caminho do Flex SDK e do `asconfigc.jar` da extensão **ActionScript & MXML**. Informe o caminho de `java.exe` se o Java estiver fora do PATH. Use o mesmo `PLAYERGLOBAL_HOME` da compilação local quando o Flex SDK precisar dele.

   ```text
   bun server/src/scripts/build-dev-test-client.mjs IP_TAILSCALE CAMINHO_FLEX CAMINHO_ASCONFIGC_JAR
   ```

   Envie ao convidado a pasta `bin/teste-dev-…` e a conta de teste. Ele abre `Abrir-jogo.cmd` e faz login. O primeiro login cria o quintal. Para encerrar o acesso, revogue o compartilhamento do dispositivo na administração do Tailscale e use `stop` com o mesmo arquivo Compose.

### Guias adicionais

| Setup Type | Documentation |
|------------|---------------|
| 🖥️ **Server Setup** | [Server & Database Configuration](https://github.com/bym-refitted/backyard-monsters-refitted/wiki/Server-&-Database-Setup) |
| 🎮 **Client Setup** | [Client Recompilation Guide](https://github.com/bym-refitted/backyard-monsters-refitted/wiki/Client-Recompilation-Guide) |
| 🐳 **Docker Setup** | [Docker Configuration](https://github.com/bym-refitted/backyard-monsters-refitted/wiki/Docker-Setup) |
| 📱 **Android Setup** | [Android APK Compilation](https://github.com/bym-refitted/backyard-monsters-refitted/wiki/Android-APK-Setup) |

## Publicar em uma VPS

1. Aponte o DNS do jogo para a VPS e libere as portas TCP `80` e `443` para o Caddy atender as conexões. O servidor do jogo, o PostgreSQL, o Redis e o chat se comunicam pela rede privada do Docker.
2. Compile `bin/bymr-local.swf` a partir da mesma versão do projeto que será publicada. Se compilar em outro computador, copie o arquivo para `bin/` na VPS. O Docker inclui o SWF e o Ruffle na imagem de produção.
3. Em `server/`, copie `example.production.env` para `.env.production`. Configure `GAME_DOMAIN`, uma senha para `DB_PASSWORD`, uma chave aleatória para `SECRET_KEY` e os dados de SMTP. Use `openssl rand -hex 32` para gerar a chave. A porta SMTP `465` usa TLS implícito e a `587` usa STARTTLS.
4. Em `server/`, compile e inicie os contêineres.

   ```sh
   docker compose --env-file .env.production -f docker-compose.production.yml build web
   docker compose --env-file .env.production -f docker-compose.production.yml up -d --no-build --wait
   ```

Abra `https://<GAME_DOMAIN>/play/`. O perfil de produção usa HTTPS e sessões assinadas. O chat passa por `wss://<GAME_DOMAIN>/play/chat` e os links de recuperação abrem `/reset-password/`. Mantenha `REQUIRE_DISCORD=false` para permitir cadastro e login com e-mail e senha pelo site. Ative a exigência de Discord quando a instância já tiver a integração de verificação.

Para atualizar a VPS, faça um backup do PostgreSQL e repita a compilação e a subida dos contêineres. O `db-init` aplica as migrações antes de o servidor começar a atender.

## Moderação

Para conceder acesso à moderação a uma conta existente, execute em `server/`, substituindo `NOME_DO_JOGADOR` pelo nome usado no jogo.

```sh
docker compose exec web bun run role:set NOME_DO_JOGADOR moderator
```

Na VPS, inclua `--env-file .env.production -f docker-compose.production.yml` após `docker compose`. Use `player` no lugar de `moderator` para revogar a função. Atualize a página para carregar o menu de acordo com a permissão atual. O painel permite buscar jogadores, ajustar o Shiny de um quintal existente e arquivar ou restaurar contas. O arquivamento desativa o acesso e mantém o quintal salvo.

<br>

## 🤝 Contributing

We welcome contributions from the community! Whether you're fixing bugs, adding features, or improving documentation, your help is appreciated.

**Ready to contribute?** Please read our [Contributing Guidelines](./CONTRIBUTING.md) to get started.

<br>

## Preservation of digital heritage
- [Exemption to PCCPSACT](https://www.federalregister.gov/documents/2018/10/26/2018-23241/exemption-to-prohibition-on-circumvention-of-copyright-protection-systems-for-access-control), exemptions to the provision of the Digital Millennium Copyright Act (“DMCA”).
- [EFGAMP](https://efgamp.eu/), the European Federation of Video Game Archives, Museums and Preservation projects.
- [UNESCO PERSIST Programme](https://unescopersist.org/), helps ensure that digital information can continue to be accessed in the future.
- [The Internet Archive](https://archive.org/), a digital library of Internet sites and other cultural artifacts in digital form.
- [Flashpoint Archive](https://flashpointarchive.org/), the webgame preservation project.
- [Adobe Flash Player Archive](https://archive.org/download/flashplayerarchive/), the Adobe Inc. archive.org Flash Player Archive.
- [Stop Killing Games](https://www.stopkillinggames.com/) a campaign advocating for the legal right to preserve and play digital games.

<br />

## License [![GPL v3](https://img.shields.io/badge/GPL%20v3-blue)](http://www.gnu.org/licenses/gpl-3.0)

```
Backyard Monsters preservation project.
Copyright (C) 2025 | The Backyard Monsters Refitted team
See the GNU General Public License <https://www.gnu.org/licenses/>.
```
