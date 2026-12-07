import type { Group, Phase, Reading } from "./model";

// Kept out of `locales/`: those files change with almost every release.

interface PdcaCopy {
  title: string;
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
  loading: string;
  failed: string;
  historyFailed: string;
  retry: string;
  now: string;
}

const pt: PdcaCopy = {
  title: "PDCA",
  phase: { P: "Planejar", D: "Fazendo", C: "Conferir", A: "Agir", none: "Sem fase" },
  group: {
    waiting: "Esperando você · quem parou primeiro",
    answered: "Respondidas · aguardando andamento",
    doing: "Trabalhando",
    plan: "Para planejar",
    none: "Sem fase",
  },
  legendTitle: "Legenda",
  legend: {
    P: "Planejar: ainda não começou",
    D: "Fazendo: em execução",
    C: "Conferir: pronto, falta alguém revisar ou aprovar",
    A: "Agir: bloqueada, precisa de uma ação",
  },
  range: { "1": "24h", "7": "7 dias", "30": "30 dias" },
  reading: { unread: "Não lido", read: "Lido", answered: "Respondido" },
  readingTitle: "Leitura",
  running: "IA trabalhando",
  idle: "sem IA rodando",
  doing: "Fazendo",
  waiting: "Parado",
  issue: "Tarefa",
  history: "Histórico",
  empty: "Nenhuma tarefa aberta",
  loading: "Carregando…",
  failed: "Não foi possível carregar as tarefas.",
  historyFailed: "Parte do histórico não carregou; a ordem pode estar incompleta.",
  retry: "Tentar de novo",
  now: "agora",
};

const en: PdcaCopy = {
  title: "PDCA",
  phase: { P: "Plan", D: "Do", C: "Check", A: "Act", none: "No phase" },
  group: {
    waiting: "Waiting for you · first stopped first",
    answered: "Answered · waiting to move on",
    doing: "Working",
    plan: "To plan",
    none: "No phase",
  },
  legendTitle: "Legend",
  legend: {
    P: "Plan: not started yet",
    D: "Do: in progress",
    C: "Check: ready, waiting for a review or approval",
    A: "Act: blocked, needs an action",
  },
  range: { "1": "24h", "7": "7 days", "30": "30 days" },
  reading: { unread: "Unread", read: "Read", answered: "Answered" },
  readingTitle: "Reading",
  running: "agent working",
  idle: "no agent running",
  doing: "Doing",
  waiting: "Stopped",
  issue: "Issue",
  history: "History",
  empty: "No open issues",
  loading: "Loading…",
  failed: "Could not load the issues.",
  historyFailed: "Some history did not load; the order may be incomplete.",
  retry: "Retry",
  now: "now",
};

export function pdcaCopy(locale: string): PdcaCopy {
  return locale.toLowerCase().startsWith("pt") ? pt : en;
}
