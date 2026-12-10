# Fork SNK: Multica com PDCA

Base atual: tag oficial `v0.14.1`, branch `snk/v0.14.1`. Servidor e banco são os oficiais; o fork só muda a tela, na web e no app.

**Este repositório é público.** Nada de clientes, endereços de servidor, senhas ou dados reais, nem em mensagem de commit.

## O que foi alterado

| Alteração | Motivo | Arquivos oficiais tocados | Quando sai |
|---|---|---|---|
| Página PDCA | Fila e tempo real por fase | `packages/views/package.json` | Se o Multica tiver tela equivalente |
| Ícone PDCA na barra lateral | Acesso à página em tela inteira | `packages/views/layout/app-rail.tsx` | Junto com a página |
| Leitura automática em toda página | Marcar Lido também no celular | `apps/web/app/[workspaceSlug]/(dashboard)/layout.tsx` | Junto com a página |
| PDCA no app desktop | Rota, leitura automática e título da aba | `apps/desktop/src/renderer/src/routes.tsx`, `packages/core/paths/tab-subject.ts`, `packages/core/paths/tab-presentation.ts` | Junto com a página |

São poucas linhas em cada arquivo oficial. O resto é só nosso e não dá conflito:

- `packages/views/pdca/`: tela, regras das fases (`model.ts`), textos (`copy.ts`) e testes
- `apps/web/app/[workspaceSlug]/(dashboard)/pdca/`: endereço da página na web
- `apps/desktop/src/main/fork/`, `apps/desktop/electron.vite.fork.config.ts`, `apps/desktop/scripts/electron-builder.fork.mjs`: app Multica PDCA
- `fork/`: gerador do app e servidor de teste
- `fork/gemeos/`: o mesmo agente em várias máquinas (gêmeos, sincronia e roteador). Não toca em código oficial e só usa a CLI `multica`. Ver o [README](fork/gemeos/README.md).

## Preparar um computador novo

Precisa de Linux x64, git, Docker, Node 22 ou mais novo e o pnpm da versão indicada em `packageManager`, no `package.json`.

```sh
git clone --filter=blob:none https://github.com/alfredo-maia/multica.git multica-fork
cd multica-fork
git remote rename origin fork
git remote add upstream https://github.com/multica-ai/multica.git
git remote set-url --push upstream DISABLED
git switch snk/v0.14.1
git fetch upstream tag v0.14.1 --no-tags
pnpm install --frozen-lockfile
```

## Atualizar para uma versão nova do Multica

Exemplo da `v0.14.1` para a `v0.15.0`. Troque os dois números nas primeiras linhas e use o mesmo terminal até o fim.

### 1. Trazer a versão nova e reaplicar o nosso

```sh
ANTIGA=v0.14.1
NOVA=v0.15.0
git status --short          # tem que sair vazio
git fetch upstream tag $NOVA --no-tags
git switch -c snk/$NOVA $NOVA
git cherry-pick $ANTIGA..snk/$ANTIGA
```

Se der conflito, será num dos arquivos oficiais da tabela: fique com a versão nova do Multica e recoloque só as nossas linhas. Para vê-las: `git diff $ANTIGA snk/$ANTIGA -- ARQUIVO`. Depois, `git add ARQUIVO` e `git cherry-pick --continue`.

A branch antiga fica intacta. Para desistir no meio: `git cherry-pick --abort`.

### 2. Conferir o que mudou

- **Status:** status novo no quadro aparece em "Sem fase" até entrar em `PHASE_BY_STATUS`, em `packages/views/pdca/model.ts`. A visão Esteira segue sozinha os fluxos cadastrados no Multica.
- **Servidor de teste:** trocar a versão da imagem em `fork/test-env/docker-compose.yml`.
- **Este arquivo:** trocar a base atual e os números dos exemplos.
- **Controle dos agentes:** ver se o app oficial mudou nesses arquivos e se `apps/desktop/src/main/fork/` precisa acompanhar:

```sh
git diff --stat $ANTIGA $NOVA -- apps/desktop/src/main/daemon-manager.ts apps/desktop/src/main/updater.ts apps/desktop/electron-builder.yml apps/desktop/electron.vite.config.ts
```

### 3. Testar

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm --filter @multica/views exec vitest run pdca layout
pnpm --filter @multica/core exec vitest run paths
pnpm --filter @multica/desktop exec vitest run
```

Só siga com tudo passando.

### 4. Ver na tela, com dados fictícios

```sh
docker compose -f fork/test-env/docker-compose.yml up -d
node fork/test-env/seed.mjs
(cd apps/web && REMOTE_API_URL=http://localhost:18090 pnpm build)
(cd apps/web && REMOTE_API_URL=http://localhost:18090 pnpm exec next start -H 127.0.0.1 -p 3900)
```

Abra http://localhost:3900/pdca-teste/pdca e entre com `teste@example.com`, código `888888`. Confira:

- [ ] a fila começa por quem parou primeiro;
- [ ] abrir uma tarefa não lida por um segundo a deixa como Lido;
- [ ] o clique abre a tarefa certa;
- [ ] nenhuma tarefa sumiu.

`Ctrl+C` para a web. Para o servidor: `docker compose -f fork/test-env/docker-compose.yml stop`.

### 5. Gerar e instalar o app

**Atualize antes o servidor de produção, com backup do banco.** App e servidor devem ficar na mesma versão.

```sh
node fork/build-desktop.mjs
ls apps/desktop/dist/fork/*.deb
sudo apt install --reinstall ./apps/desktop/dist/fork/multica-pdca-*-linux-amd64.deb
```

O gerador para com erro se o código oficial que controla os agentes ou a atualização automática entrar no app. Nesse caso não contorne: o Multica mudou um arquivo de nome, e o `electron.vite.fork.config.ts` precisa acompanhar.

### 6. Salvar

```sh
git add -A && git commit -m "chore(fork): update to $NOVA"
git push fork snk/$NOVA
```

Se o GitHub recusar com `without workflow scope`, rode `gh auth refresh -h github.com -s workflow` e envie de novo.

**Nunca envie tags `v*` (`git push --tags`) para o fork:** elas disparam a publicação oficial do Multica no GitHub.

## App "Multica PDCA" (Linux)

- Instala ao lado do app oficial, com nome, pacote e pasta de dados próprios.
- Só lê o estado do daemon: não liga, não para, não reinicia e não escreve em `~/.multica`. Mantenha o app oficial, que cuida dos agentes.
- Não se atualiza sozinho e não abre links `multica://`, por isso o login é por e-mail e código.
- Usa o servidor de `~/.multica/desktop.json`.

## Ligar os agentes junto com o PC (Linux)

Quem liga os agentes (o daemon) é o app **oficial**. O Multica PDCA só mostra o estado deles, para os dois apps não disputarem o mesmo daemon e derrubarem um agente no meio da tarefa. Por isso as chaves do daemon aparecem travadas no PDCA.

Sem esta configuração, depois de reiniciar o PC os agentes ficam offline até alguém abrir o app oficial. Para ele abrir sozinho ao entrar no Linux:

```sh
mkdir -p ~/.config/autostart
cat > ~/.config/autostart/multica-oficial.desktop <<'FIM'
[Desktop Entry]
Type=Application
Name=Multica (liga os agentes)
Comment=Abre o Multica oficial ao entrar, para ligar o daemon
Exec=/opt/Multica/multica-desktop
Icon=multica
Terminal=false
X-GNOME-Autostart-enabled=true
FIM
```

- No app oficial, deixe **Iniciar automaticamente ao abrir** ligado e **Parar automaticamente ao sair** desligado.
- Os agentes sobem só depois do login. Com eles no ar, a janela do oficial pode ser fechada.
- Agentes offline depois de reiniciar: abra o Multica oficial. Não use `multica daemon start` sem o perfil do app, porque ele liga outra conta.
- Para desfazer, apague `~/.config/autostart/multica-oficial.desktop`.

## Voltar atrás

Instale o `.deb` da versão anterior com `sudo apt install --allow-downgrades ./ARQUIVO.deb`; guarde sempre o último que funcionou. Isso volta só o app. Voltar o servidor de produção exige o backup do banco feito antes de atualizar.

## Pedir para um agente fazer

> Leia o `FORK.md` e atualize o fork para a versão X.Y.Z, até o passo 4. Não envie nada ao GitHub, não mexa no servidor de produção nem nos agentes. Me diga os conflitos, o resultado dos testes e o que mudou no controle dos agentes.
