# Gêmeos: o mesmo agente em várias máquinas

No Multica cada agente roda num único runtime, e o runtime pertence a uma máquina. Para o mesmo agente atender de várias máquinas, cada uma ganha uma cópia dele, o **gêmeo**, chamado `<agente>-<máquina>`. O agente original (o **canônico**) mantém nome e histórico e é a fonte da configuração.

| Script | O que faz | Onde roda |
|---|---|---|
| `doctor.mjs` | Confere se a máquina pode receber trabalho: daemon próprio, runtimes online, CLIs, Java, `gh`, libs, clones e hosts | Em cada máquina |
| `sync.mjs` | Cria os gêmeos que faltam e copia a configuração do canônico para eles | Em uma máquina, sob demanda ou diariamente |
| `router.mjs` | Move cada issue para o gêmeo de uma máquina online, mantendo a issue na mesma máquina enquanto ela estiver de pé | Numa máquina sempre ligada, a cada minuto |

Os três só leem, a menos que recebam `--apply` (ou `--create`). Usam apenas a CLI `multica`, sem dependências.

## Configuração

Fica fora do repositório, em `~/.config/multica-gemeos/config.json`, ou no caminho indicado por `GEMEOS_CONFIG`:

```json
{
  "workspace_id": "<uuid do workspace>",
  "multica_bin": "multica",
  "separator": "-",
  "machines": {
    "pc1": { "daemon_id": "<conteúdo de ~/.multica/daemon.id no pc1>" },
    "srv": { "daemon_id": "<...>" }
  },
  "agents": ["executor", "revisor", "monitor"],
  "no_twins": ["monitor"],
  "router": {
    "affinity_key": "maquina",
    "never_route": ["backlog", "done", "cancelled", "blocked", "in_review"],
    "disabled_machines": []
  },
  "doctor": {
    "repos_dir": "~/multica-repos/projeto",
    "hosts": ["erp.exemplo:8180"],
    "providers": ["claude", "codex", "cursor-agent"]
  }
}
```

- `agents`: os canônicos. `no_twins`: os que rodam numa máquina só, como tarefas agendadas e coleta de aprendizados, para não duplicar.
- Uma máquina só recebe gêmeo de um agente se tiver runtime do mesmo provedor. O `sync` avisa quando falta.
- `disabled_machines`: tira do roteador uma máquina cujo `doctor` falhou.

## Uso

```sh
node fork/gemeos/doctor.mjs                    # em cada máquina
node fork/gemeos/sync.mjs                      # o que falta e o que difere
node fork/gemeos/sync.mjs --create             # cria os gêmeos que faltam
node fork/gemeos/sync.mjs --apply --with-secrets   # copia também custom_env e mcp_config
node fork/gemeos/router.mjs --verbose          # decisões, sem agir
node fork/gemeos/router.mjs --apply            # age (cron a cada minuto)
```

`--only a,b` limita o `sync` a alguns canônicos.

## O que é copiado

- **Sempre:** descrição, instruções, `custom_args`, limite de tarefas, permissão de invocação, conversation starters, skills e servidores MCP do workspace.
- **Só com `--with-secrets`:** `custom_env` e `mcp_config`. Passam por stdin e nunca são impressos. `SNK_AGENT_ID`, se existir, recebe o id do gêmeo, para a auditoria mostrar quem agiu.
- **Nunca:** modelo, nível de raciocínio, runtime e `runtime_config`, que dependem do runtime da máquina.

Permissões dadas a um agente pelo id dele em sistemas externos, como listas de quem pode gravar em produção, não passam para o gêmeo. Cada gêmeo precisa ser autorizado à parte.

## Roteador

Para cada issue aberta atribuída a um canônico ou gêmeo:

1. Com uma execução em andamento, a issue fica onde está.
2. Se a metadata `maquina` aponta para uma máquina pronta, a issue vai ou fica nela (afinidade).
3. Se a máquina atual está pronta, a issue fica e ganha a afinidade.
4. Senão, vai para o gêmeo da máquina pronta com mais vaga. As execuções ainda na fila da máquina antiga são canceladas antes, para não rodarem em dobro quando ela voltar.

Uma máquina está pronta quando todos os runtimes dela estão online e ela não está em `disabled_machines`.

## Testes

```sh
node --test fork/gemeos/lib.test.mjs
```
