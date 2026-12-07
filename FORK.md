# Fork SNK

Base: tag oficial `v0.14.1`. Servidor e banco são os oficiais; o fork só muda a tela web.

| Alteração | Motivo | Arquivos oficiais tocados | Quando sai |
|---|---|---|---|
| Página PDCA | Fila e tempo real por fase | `packages/views/package.json` (1 linha) | Se o Multica tiver tela equivalente |
| Ícone PDCA na barra lateral | Acesso à página em tela inteira | `packages/views/layout/app-rail.tsx` (2 linhas) | Junto com a página |
| Leitura automática em toda página | Marcar Lido também no celular | `apps/web/app/[workspaceSlug]/(dashboard)/layout.tsx` (2 linhas) | Junto com a página |

Arquivos só nossos: `packages/views/pdca/`, `apps/web/app/[workspaceSlug]/(dashboard)/pdca/`, `fork/`, `FORK.md`.

## Atualizar para uma versão nova

1. `git fetch upstream tag vNOVA --no-tags`
2. `git switch -c snk/vNOVA vNOVA`
3. `git cherry-pick vANTIGA..snk/vANTIGA`
4. Conferir status novos em `packages/views/pdca/model.ts` e a versão em `fork/test-env/docker-compose.yml`.
5. `pnpm install --frozen-lockfile`, `pnpm typecheck`, testes de `packages/views` e build da web.

A imagem web usa sempre a mesma versão do servidor. O repositório é público: nada de clientes, senhas ou dados reais.
