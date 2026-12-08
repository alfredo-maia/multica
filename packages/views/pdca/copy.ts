import type { Group, Phase, Reading } from "./model";

// Kept out of `locales/`: those files change with almost every release.

interface PdcaCopy {
  title: string;
  pipeline: string;
  pipelineGroup: Record<Group, string>;
  noPipeline: string;
  outside: string;
  inStage: string;
  total: string;
  queuedRun: string;
  phase: Record<Phase, string>;
  group: Record<Group, string>;
  legendTitle: string;
  legend: Record<Exclude<Phase, "none">, string>;
  range: Record<string, string>;
  reading: Record<Reading, string>;
  readingTitle: string;
  running: string;
  idle: string;
  doing: string;
  waiting: string;
  issue: string;
  history: string;
  empty: string;
  emptyProject: string;
  project: string;
  allProjects: string;
  noProject: string;
  searchProject: string;
  queued: (count: number) => string;
  loading: string;
  failed: string;
  historyFailed: string;
  retry: string;
  now: string;
  nowTitle: string;
  live: string;
  liveLegend: string;
  stoppedFor: (span: string) => string;
}

const pt: PdcaCopy = {
  title: "PDCA",
  pipeline: "Esteira",
  pipelineGroup: {
    waiting: "Sua fila · quem parou primeiro",
    answered: "Respondidas · aguardando andamento",
    doing: "Com a IA",
    plan: "Ainda não começou",
    none: "Sem fase",
  },
  noPipeline: "Não foi possível carregar a esteira.",
  outside: "Fora da esteira",
  inStage: "Na etapa",
  total: "Total",
  queuedRun: "IA vai começar",
  phase: { P: "Backlog", D: "Codando", C: "QA", A: "Esperando", none: "Sem fase" },
  group: {
    waiting: "Sua fila · quem parou primeiro",
    answered: "Respondidas · aguardando andamento",
    doing: "Codando",
    plan: "Backlog",
    none: "Sem fase",
  },
  legendTitle: "Legenda",
  legend: {
    P: "Backlog: ainda não começou",
    D: "Codando: em desenvolvimento",
    C: "QA: pronto, falta alguém testar ou aprovar",
    A: "Esperando: bloqueada, precisa de uma ação",
  },
  range: { "1": "24h", "7": "7 dias", "30": "30 dias" },
  reading: { unread: "Não lido", read: "Lido", answered: "Respondido" },
  readingTitle: "Leitura",
  running: "IA trabalhando",
  idle: "sem IA rodando",
  doing: "Codando",
  waiting: "Parado",
  issue: "Tarefa",
  history: "Histórico",
  empty: "Nenhuma tarefa aberta",
  emptyProject: "Nenhuma tarefa aberta neste projeto",
  project: "Projeto",
  allProjects: "Todos os projetos",
  noProject: "Sem projeto",
  searchProject: "Buscar projeto…",
  queued: (count) => `${count} na fila`,
  loading: "Carregando…",
  failed: "Não foi possível carregar as tarefas.",
  historyFailed: "Parte do histórico não carregou; a ordem pode estar incompleta.",
  retry: "Tentar de novo",
  now: "agora",
  nowTitle: "Agora",
  live: "Em conversa",
  liveLegend: "Em atividade: você ou a IA mexendo",
  stoppedFor: (span) => `Parada ${span}`,
};

const en: PdcaCopy = {
  title: "PDCA",
  pipeline: "Pipeline",
  pipelineGroup: {
    waiting: "Your queue · first stopped first",
    answered: "Answered · waiting to move on",
    doing: "With the agent",
    plan: "Not started yet",
    none: "No phase",
  },
  noPipeline: "Could not load the pipeline.",
  outside: "Outside the pipeline",
  inStage: "On stage",
  total: "Total",
  queuedRun: "agent about to start",
  phase: { P: "Backlog", D: "Coding", C: "QA", A: "Waiting", none: "No phase" },
  group: {
    waiting: "Your queue · first stopped first",
    answered: "Answered · waiting to move on",
    doing: "Coding",
    plan: "Backlog",
    none: "No phase",
  },
  legendTitle: "Legend",
  legend: {
    P: "Backlog: not started yet",
    D: "Coding: in development",
    C: "QA: ready, waiting for a test or approval",
    A: "Waiting: blocked, needs an action",
  },
  range: { "1": "24h", "7": "7 days", "30": "30 days" },
  reading: { unread: "Unread", read: "Read", answered: "Answered" },
  readingTitle: "Reading",
  running: "agent working",
  idle: "no agent running",
  doing: "Coding",
  waiting: "Stopped",
  issue: "Issue",
  history: "History",
  empty: "No open issues",
  emptyProject: "No open issues in this project",
  project: "Project",
  allProjects: "All projects",
  noProject: "No project",
  searchProject: "Search projects…",
  queued: (count) => `${count} in queue`,
  loading: "Loading…",
  failed: "Could not load the issues.",
  historyFailed: "Some history did not load; the order may be incomplete.",
  retry: "Retry",
  now: "now",
  nowTitle: "Now",
  live: "In conversation",
  liveLegend: "Active: you or an agent on it",
  stoppedFor: (span) => `Stopped ${span}`,
};

export function pdcaCopy(locale: string): PdcaCopy {
  return locale.toLowerCase().startsWith("pt") ? pt : en;
}
