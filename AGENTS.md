# Integração com o portfólio

O [portfolio-core](https://github.com/MuriloIuryBarbosa/portfolio-core) coordena o catálogo de Shurillo, a navegação entre projetos e a configuração compartilhada da VPS. Consulte as regras de integração do core antes de implementar uma funcionalidade.

- Implemente as funcionalidades do jogo, do launcher e do painel neste repositório. A página pública do Quintal é acessada pelo portfólio em `/quintal-dos-monstros/`.
- Preserve os endereços consumidos pelo launcher e pelo jogo. Inclua as rotas públicas existentes do painel, da API, do chat, dos downloads e da recuperação de senha nas verificações de uma alteração de proxy.
- Registre no core mudanças de rota, navegação entre projetos ou configuração compartilhada antes de publicar a implementação. Acompanhe alterações que envolvam mais de um repositório pelo core.
- Mantenha a paridade dos recursos de conta, comunidade, notícias e moderação entre o launcher e o painel web. Ao implementar, corrigir e publicar um recurso do launcher, atualize também a interface web correspondente, reutilize a API e valide as duas interfaces. Inclua essa verificação nas futuras publicações. A execução do jogo continua pelo launcher.
- Ao publicar o launcher, sincronize `server/public/launcher-release.json` com a release estável verificada e publique o manifesto na VPS. Valide que o atualizador consegue consultar o manifesto público e que o instalador corresponde ao tamanho e SHA-256 informados.
