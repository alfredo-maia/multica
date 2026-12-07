# Fork SNK

Base: tag oficial `v0.14.1`. Servidor e banco são os oficiais; o fork só muda a tela, na web e no app.

| Alteração | Motivo | Arquivos oficiais tocados | Quando sai |
|---|---|---|---|
| Página PDCA | Fila e tempo real por fase | `packages/views/package.json` (1 linha) | Se o Multica tiver tela equivalente |
| Ícone PDCA na barra lateral | Acesso à página em tela inteira | `packages/views/layout/app-rail.tsx` (2 linhas) | Junto com a página |
| Leitura automática em toda página | Marcar Lido também no celular | `apps/web/app/[workspaceSlug]/(dashboard)/layout.tsx` (2 linhas) | Junto com a página |
| PDCA no app desktop | Rota, leitura automática e título da aba | `apps/desktop/src/renderer/src/routes.tsx`, `packages/core/paths/tab-subject.ts`, `tab-presentation.ts` (poucas linhas cada) | Junto com a página |

Arquivos só nossos: `packages/views/pdca/`, `apps/web/app/[workspaceSlug]/(dashboard)/pdca/`, `apps/desktop/src/main/fork/`, `apps/desktop/electron.vite.fork.config.ts`, `apps/desktop/scripts/electron-builder.fork.mjs`, `fork/`, `FORK.md`.

## App "Multica PDCA" (Linux)

Gerar: `node fork/build-desktop.mjs`. O `.deb` sai em `apps/desktop/dist/fork/`.

Instala ao lado do app oficial, com nome, pasta de dados e pacote próprios. Só lê o estado do daemon: não liga, não para, não reinicia e não escreve em `~/.multica`. Não se atualiza sozinho e não abre links `multica://`, por isso o login é por e-mail e código.

## Atualizar para uma versão nova

1. `git fetch upstream tag vNOVA --no-tags`
2. `git switch -c snk/vNOVA vNOVA`
3. `git cherry-pick vANTIGA..snk/vANTIGA`
4. Conferir status novos em `packages/views/pdca/model.ts` e a versão em `fork/test-env/docker-compose.yml`.
5. `pnpm install --frozen-lockfile`, `pnpm typecheck`, testes de `packages/views` e `apps/desktop`, build da web e do app.

A imagem web usa sempre a mesma versão do servidor. O repositório é público: nada de clientes, senhas ou dados reais.
