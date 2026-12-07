// Fills the LOCAL test server with made-up issues and a backdated history.
// Run from the repository root: node fork/test-env/seed.mjs
import { createRequire } from "node:module";
const pg = createRequire(new URL("../../package.json", import.meta.url))("pg");

const API = "http://localhost:18090";
const EMAIL = "teste@example.com";
const SLUG = "pdca-teste";
const H = 3_600_000;
let token = "", wsId = "";

async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(wsId && { "X-Workspace-ID": wsId }),
    },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

await call("POST", "/auth/send-code", { email: EMAIL });
token = (await call("POST", "/auth/verify-code", { email: EMAIL, code: "888888" })).token;
if ((await call("GET", "/api/workspaces")).some((w) => w.slug === SLUG)) {
  console.log("already seeded");
  process.exit(0);
}
wsId = (await call("POST", "/api/workspaces", { name: "PDCA Teste", slug: SLUG, issue_prefix: "TST" })).id;

const custom = [
  ["desenvolvimento", "Desenvolvimento"],
  ["teste_entrega", "Teste e entrega"],
  ["aprovacao_spec", "Aprovação SPEC"],
  ["status_novo", "Status novo"],
];
for (const [key, name] of custom) {
  await call("POST", "/api/issue-statuses", { key, name, category: "started", color: "#3b82f6" });
}

// [title, [hours ago, status]...]: the first entry is the creation.
const issues = [
  ["Ajustar relatório de vendas", [150, "todo"], [140, "desenvolvimento"], [120, "teste_entrega"], [96, "blocked"]],
  ["Corrigir filtro da tela de pedidos", [60, "todo"], [50, "desenvolvimento"], [44, "blocked"], [30, "desenvolvimento"], [20, "blocked"]],
  ["Validar cálculo do frete", [80, "todo"], [70, "desenvolvimento"], [52, "teste_entrega"]],
  ["Aprovar especificação do estoque", [12, "backlog"], [5, "aprovacao_spec"]],
  ["Criar botão de reprocessar", [30, "todo"], [3, "desenvolvimento"]],
  ["Melhorar mensagem de erro", [26, "todo"], [9, "in_progress"]],
  ["Planejar tela de indicadores", [200, "backlog"]],
  ["Levantar campos do cadastro", [18, "todo"]],
  ["Tarefa em status desconhecido", [40, "todo"], [10, "status_novo"]],
  ["Tarefa concluída (não aparece)", [90, "todo"], [40, "done"]],
];
const db = new pg.Client("postgres://multica:multica@localhost:15439/multica?sslmode=disable");
await db.connect();
const ago = (hours) => new Date(Date.now() - hours * H);
for (const [title, [created, first], ...moves] of issues) {
  const issue = await call("POST", "/api/issues", { title, status: first });
  for (const [, status] of moves) await call("PUT", `/api/issues/${issue.id}`, { status });
  await db.query("UPDATE issue SET created_at = $2 WHERE id = $1", [issue.id, ago(created)]);
  const { rows } = await db.query(
    "SELECT id FROM activity_log WHERE issue_id = $1 AND action = 'status_changed' ORDER BY created_at",
    [issue.id],
  );
  if (rows.length !== moves.length) throw new Error(`${title}: ${rows.length} changes recorded, expected ${moves.length}`);
  for (const [i, row] of rows.entries()) {
    await db.query("UPDATE activity_log SET created_at = $2 WHERE id = $1", [row.id, ago(moves[i][0])]);
  }
}
await db.query(
  `UPDATE "user" SET onboarded_at = now(), onboarding_questionnaire = COALESCE(onboarding_questionnaire, '{}'::jsonb), language = 'pt-BR' WHERE email = $1`,
  [EMAIL],
);
await db.end();
console.log(`seeded ${issues.length} issues: http://localhost:3900/${SLUG}/pdca`);
