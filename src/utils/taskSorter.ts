import type { UITask } from '../types/task';

/**
 * Retorna o timestamp de início do dia (00:00:00.000) no fuso horário local.
 */
export function getStartOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function comparePendingFirst(a: UITask, b: UITask): number {
  if ((a.status === 'pending') !== (b.status === 'pending')) {
    return a.status === 'pending' ? -1 : 1;
  }
  return 0;
}

function comparePriorityDesc(a: UITask, b: UITask): number {
  return b.priority - a.priority;
}

function compareDueDay(a: UITask, b: UITask): number {
  const hasDateA = a.dueDate !== null;
  const hasDateB = b.dueDate !== null;

  if (hasDateA && hasDateB) {
    return getStartOfDay(a.dueDate!) - getStartOfDay(b.dueDate!);
  }
  if (hasDateA && !hasDateB) {
    return -1;
  }
  if (!hasDateA && hasDateB) {
    return 1;
  }
  return 0;
}

function compareDueTimestamp(a: UITask, b: UITask): number {
  if (a.dueDate !== null && b.dueDate !== null) {
    return a.dueDate - b.dueDate;
  }
  return 0;
}

/**
 * Ordenação principal de tarefas (TickTick + GTD):
 * 1. Status: pendentes antes de concluídas
 * 2. Dia (data de vencimento): tarefas agendadas em ordem cronológica de dias (mais antigas/atrasadas primeiro)
 * 3. Tarefas sem data: posicionadas após as tarefas com data
 * 4. Prioridade: para tarefas no mesmo dia (ou ambas sem data), maior prioridade primeiro (3 -> 2 -> 1 -> 0)
 * 5. Desempate: horário exato da dueDate (mais cedo primeiro) -> sortOrder / ordem de criação
 */
export function compareTasksByDayThenPriority(a: UITask, b: UITask): number {
  return (
    comparePendingFirst(a, b) ||
    compareDueDay(a, b) ||
    comparePriorityDesc(a, b) ||
    compareDueTimestamp(a, b) ||
    a.sortOrder - b.sortOrder
  );
}

/**
 * Ordenação para a lista de Hoje (prioridade acima de data):
 * 1. Status: pendentes antes de concluídas
 * 2. Prioridade: maior prioridade primeiro (3 -> 2 -> 1 -> 0)
 * 3. Data de vencimento: ordem cronológica (atrasadas/mais cedo primeiro; sem data por último)
 * 4. Desempate: sortOrder / ordem de criação
 */
export function compareTasksByPriorityThenDay(a: UITask, b: UITask): number {
  return (
    comparePendingFirst(a, b) ||
    comparePriorityDesc(a, b) ||
    compareDueDay(a, b) ||
    compareDueTimestamp(a, b) ||
    a.sortOrder - b.sortOrder
  );
}

/**
 * Ordenação do histórico de tarefas concluídas:
 * - Agrupamento por dia de conclusão mais recente (dias mais recentes primeiro)
 * - No mesmo dia de conclusão, maior prioridade primeiro
 * - Desempate pelo horário exato de conclusão
 */
export function compareCompletedTasks(a: UITask, b: UITask): number {
  const timeA = a.completedAt ?? a.updatedAt;
  const timeB = b.completedAt ?? b.updatedAt;
  const dayA = getStartOfDay(timeA);
  const dayB = getStartOfDay(timeB);

  if (dayA !== dayB) {
    return dayB - dayA; // Dias mais recentes primeiro
  }

  if (a.priority !== b.priority) {
    return b.priority - a.priority; // Maior prioridade primeiro
  }

  return timeB - timeA;
}
