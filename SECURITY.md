# Segurança do Quintal dos Monstros

## Comunicar um problema

Use a opção **Report a vulnerability** na aba **Security** do GitHub, quando disponível, ou procure a administração em um canal privado. Informe qual versão foi afetada, onde o problema ocorre e qual é o impacto observado. Use uma instância local com contas de teste para investigar. A VPS pública atende jogadores e os testes nela exigem autorização da administração.

Remova credenciais, cookies, tokens, dados de jogadores e informações administrativas de imagens, trechos de log e anexos antes de enviar um relato.

## Preparar uma publicação

- Versione código, documentação, migrações e arquivos de exemplo com valores fictícios.
- Guarde as credenciais do PostgreSQL, a chave de sessão, as credenciais do SMTP, os tokens do GitHub e as chaves SSH em arquivos privados ou no gerenciador de segredos.
- Confira a lista e o conteúdo dos arquivos preparados pelo Git antes do commit. Mantenha cópias do banco e logs de produção na VPS ou em armazenamento privado.
- Publique imagens do servidor e instaladores a partir do commit validado. Use a tag de produção para identificar o código ativo e a tag do launcher para identificar o instalador.
- Mantenha o PostgreSQL e o Redis na rede interna dos contêineres. O Caddy recebe as conexões públicas do jogo por HTTPS.

Se uma credencial for publicada acidentalmente, revogue-a e substitua-a no serviço correspondente. Revise o histórico e os artefatos públicos para identificar outras cópias.
