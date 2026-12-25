# AGENTS.md — Meu GTD (TickTick Core + GTD)

Guia conciso de contexto, arquitetura e regras de negócio para agentes de IA e desenvolvedores. Otimizado para baixo consumo de tokens.

---

## 1. Escopo & Não-Escopo

- **Propósito:** Aplicativo offline-first de gerenciamento de tarefas inspirado no **TickTick** e estruturado pelo método **GTD (Getting Things Done)**, com módulo dedicado de **Anotações em pastas hierárquicas**, **Projetos**, **Calendário**, **Lembretes** e **Compartilhamento colaborativo**.
- **FORA DE ESCOPO (Proibido adicionar):**
  - ❌ Pomodoro
  - ❌ Rastreador de hábitos
  - ❌ Matriz de Eisenhower

---

## 2. Stack, Arquitetura & Persistência

- **Frontend:** React 18, TypeScript (`strict: true`), Vite 6, Tailwind CSS 4, Lucide Icons, PWA (`vite-plugin-pwa`).
- **Mobile Nativo:** Capacitor 6 (iOS/Android) — Haptics, Keyboard, StatusBar e Local Notifications (`src/lib/native.ts`, `src/lib/notifications.ts`).
- **Backend & Banco:** Cloudflare Workers (`worker/`) + Cloudflare D1 (SQLite) com schema Drizzle ORM (`src/db/schema.ts`) e migrações SQL em `migrations/`.
- **Autenticação:** Multi-usuário por e-mail/senha com sessão via Bearer Token (`worker/auth.ts`, `src/lib/auth.ts`, `AuthScreen`).
- **Offline-First & Sync:** Fila local de mutações (`src/db/syncQueue.ts`) com sincronização e reconciliação **Last-Write-Wins (LWW)** via `/api/sync/pull` e `/api/sync/push` (`src/db/syncManager.ts`, `worker/sync.ts`).
- **Imagens:** Anexos de tarefas e notas são comprimidos no cliente para **Base64 WebP** (`src/utils/imageUpload.ts`).

---

## 3. Regras Estritas de UI/UX ("Native Feel")

1. **Anti-Browser Behavior:**
   - `user-select: none;` global; `user-select: text;` **apenas** em `input` e `textarea`.
   - `-webkit-touch-callout: none;` e `-webkit-tap-highlight-color: transparent;`.
   - `overscroll-behavior-y: none;` no root (scroll elástico travado; permitir apenas em containers `.native-scroll-container`).
   - Menu de contexto bloqueado no Web (`onContextMenu={(e) => e.preventDefault()}`).
2. **Componentes 100% Personalizáveis (Proibido Componentes Legados da Web):**
   - ❌ **Proibido usar controles nativos legados do browser:** `<select>`, `<option>`, `<input type="date">`, `<input type="time">`, `<input type="color">`, `<input type="number">` com spinners nativos, `alert()`, `confirm()`, `prompt()` ou tooltips nativos via atributo `title`.
   - ✅ **Obrigatório usar componentes customizados (`src/components/ui/`):** `CustomSelect`, `CustomSegmentedControl`, `CustomNumberStepper`, `CustomDatePicker`, `CustomTimePicker`, `CustomRecurrencePicker`, `CustomReminderPicker` (em `CustomControls.tsx`) e modais/sheets próprios (`ConfirmModal`, `NewProjectModal`, `NewFolderModal`, `DatabaseErrorModal`) no tema dark nativo.
3. **Design System Mobile-First, Tipografia Dinâmica & Alvos de Toque (`src/styles/globals.css`):**
   - **Escala de Fonte do Dispositivo (Dynamic Type / Android Font Scale):**
     - `html` usa `font: -apple-system-body` no iOS (`@supports (-webkit-touch-callout: none)`) e `text-size-adjust: auto`, permitindo que `1rem` acompanhe o ajuste de tamanho de texto do sistema operacional (iOS e Android).
     - ❌ **Proibido usar tamanhos de fonte hardcoded em `px`** (`text-[10px]`, `text-[11px]`, etc.).
     - ✅ **Obrigatório usar a escala tipográfica em `rem` definida em `@theme`:** `text-2xs` (`0.6875rem`, apenas micro-badges/contadores), `text-xs` (`0.75rem`, metadados/labels), `text-sm` (`0.875rem`, texto secundário/botões), `text-base` (`1rem`, texto principal/inputs), `text-lg` (`1.125rem`), `text-xl` (`1.25rem`).
     - Inputs mobile usam `font-size: max(1rem, 16px)` para evitar auto-zoom no Safari iOS sem travar o crescimento em fontes grandes.
   - **Alvos de Toque Mínimos (Apple HIG 44px / Material 48px):**
     - Todo botão ou elemento clicável no mobile deve ter **área tocável mínima de `44×44px` (`2.75rem`, `min-h-11 min-w-11`)**, podendo compactar no desktop (`md:min-h-9 md:min-w-9`).
     - Para controles visualmente compactos (ex.: checkboxes, botões inline), aplicar a classe utilitária `.touch-hit-expand` (expansão invisível via `::after` para ≥ 44×44px).
     - Preferir sempre os átomos padronizados `Button` (`src/components/atoms/Button.tsx`) e `IconButton` (`src/components/atoms/IconButton.tsx`) antes de criar novos botões crus.

---

## 4. Arquitetura de Componentes — Atomic Design ⚛️

**Regra fundamental: reutilizar antes de recriar.** Antes de criar qualquer componente novo, verifique se já existe um equivalente ou se um existente pode ser estendido via props.

### Estrutura de Pastas Obrigatória

```
src/components/
├── atoms/          # Unidades mínimas, sem dependências internas
├── molecules/      # Combinação de 2+ átomos com lógica simples
├── organisms/      # Seções complexas com lógica de negócio
├── templates/      # Layouts de página sem dados reais
└── ui/             # Controles customizados globais (CustomControls, modais, etc.)
```

### Definição das Camadas (Exemplos Reais do Projeto)

| Camada          | O que é                                                                         | Exemplos atuais                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Atom**        | Elemento UI indivisível, sem lógica de negócio. Aceita apenas props primitivas. | `Button`, `IconButton`, `PriorityCheckbox`, `DateBadge`, `RecurrenceBadge`, `ReminderBadge`, `ShareBadge`, `NoteFolderBadge`, `EmptyState`, `SheetHandle`, `BuildInfo` |
| **Molecule**    | Composição de átomos com lógica de apresentação simples.                        | `TaskRow`, `SwipeableTaskRow`, `SubtaskItem`, `TaskMetaBadges`, `CompletedTasksSection`, `FutureTasksSection`, `NoteCard`, `ProjectCard`, `FolderListItem`, `FolderTile`, `RichMarkdownRenderer`, `SyncStatusButton`, `ShareMemberRow`, `ShareInvitationCard`, `TaskImageGallery`, `ImageViewerModal`, `NLPPreviewPills`, `PasswordInput` |
| **Organism**    | Seção autônoma com acesso a estado/contexto e lógica de negócio.                | `TaskList`, `QuickCaptureBar`, `Sidebar`, `MobileDrawer`, `MainHeader`, `TaskDetailSheet`, `CalendarGrid`, `CalendarDayPanel`, `ProjectsHub`, `NotesView`, `NoteEditorSheet`, `SharedView`, `ShareModal`, `TrashView`, `SettingsView`, `AuthScreen` |
| **Template**    | Esqueleto de página (layout puro, sem dados).                                   | Layouts estruturais em `src/components/templates/`                                                                                                               |
| **UI (global)** | Controles de formulário e modais reutilizáveis em qualquer camada.              | `CustomControls.tsx`, `ConfirmModal`, `NewProjectModal`, `NewFolderModal`, `DatabaseErrorModal`                                                                  |

### Regras de Criação

1. **Antes de criar** → busque em `atoms/`, `molecules/`, `organisms/` e `ui/`.
2. **Atomic flow:** Átomos **não** importam Moléculas nem Organismos. Moléculas **não** importam Organismos. Dependência sempre **de baixo para cima** (`atoms` → `molecules` → `organisms` → `templates`).
3. **Props sobre duplicação:** Se um componente existente precisa de uma variação pequena, adicione uma prop (`variant`, `size`, `color`) em vez de criar um novo arquivo.
4. **Um arquivo por componente:** Cada componente tem seu próprio arquivo nomeado em PascalCase igual ao nome do componente exportado.
5. **Sem lógica de negócio em átomos/moléculas:** Acesso a banco, hooks de dados e chamadas de serviço ficam exclusivamente em Organismos ou acima.

---

## 5. Regras de Negócio & Funcionalidades Core

### 5.1. Quick Capture & NLP Parser (`src/utils/nlpParser.ts`)

- **Prioridade:** `!0`/`!nenhuma`, `!1`/`!baixa`/`!low`, `!2`/`!media`/`!média`, `!3`/`!alta`/`!urgente`/`!high`.
- **Lista:** `~lista` ou `~"Nome da Lista"` (default: `inbox`).
- **Datas (PT-BR):** `hoje`, `amanhã`, `depois de amanhã`, `próxima semana`, dias da semana (`segunda`..`domingo`), offsets (`+3d`) e `dd/mm`. Extrai e remove da string do título.
- **Recorrência (PT-BR):** `todo dia`/`diariamente`, `toda semana`/`semanal`, `todo mês`/`mensal`, `todo ano`/`anual`, `a cada N dias|semanas|meses|anos`, e modificador `após concluir`.
- **Lembretes (PT-BR):** `lembrar no dia [às HH:mm]`, `lembrar N dias antes [às HH:mm]`, `lembrete:Nd` (horário padrão `09:00`).

### 5.2. Modos de Navegação, Smart Views GTD & Calendário

- **Dois modos principais (`appMode`):** `tasks` (Tarefas GTD) e `notes` (Anotações).
- **Inbox (`inbox`):** Entrada não-processada.
- **Hoje (`today`):** Vencimento `<= hoje 23:59`.
- **Próximos Dias (`next_days`):** Vencimento nos dias seguintes (`> hoje 23:59`, excluindo o dia atual).
- **Calendário (`calendar`):** Grade Mensal ou Semanal com tarefas agendadas, eventos/aniversários e projeção de ocorrências recorrentes `fixed`.
- **Ações Seguintes (`next_actions`):** Exibe tarefas imediatas (sem data ou vencimento em até 10 dias). Tarefas com vencimento superior a 10 dias ficam agrupadas na seção interna retrátil **Ações Futuras**.
- **Algum Dia (`someday`):** Ideias futuras sem compromisso ativo.
- **Projetos (`projects` / listas customizadas):** Hub de projetos (`ProjectsHub`) e listas personalizadas com cor e ícone.
- **Compartilhadas (`shared`):** Convites pendentes e listas/tarefas compartilhadas com o usuário.
- **Concluídas (`completed`):** Histórico centralizado de tarefas concluídas, além da seção retrátil "Concluídas (N)" nas listas ativas.
- **Lixeira (`trash`):** Tarefas e notas removidas (soft-delete) com restauração e exclusão definitiva.
- **Configurações (`settings`):** Conta, troca de senha, sincronização e preferências.

### 5.3. Sistema de Repetições (`src/utils/recurrence.ts`)

- **Recorrência Padrão (`fixed` / Por Data Fixa):** Calcula a próxima ocorrência a partir do `due_date` original (ideal para aniversários anuais, contas mensais, eventos fixos).
- **Recorrência por Dia de Conclusão (`after_completion` / Após Concluir):** Calcula a próxima ocorrência somando o intervalo a partir de `completed_at`.
- Ao concluir uma tarefa recorrente, a ocorrência atual é concluída e a próxima ocorrência pendente é gerada automaticamente na nova data calculada.

### 5.4. Lembretes & Notificações (`src/utils/reminder.ts`, `src/lib/notifications.ts`)

- Tarefas suportam múltiplos lembretes (`TaskReminder`: `offsetDays` + `time` em `"HH:mm"`, padrão `"09:00"`).
- Agendamento local no mobile via `@capacitor/local-notifications`.

### 5.5. Subtarefas, Fixação & Anexos

- Tarefas suportam hierarquia de subtarefas (`parentTaskId`), fixação no topo (`isPinned`), descrição em Markdown e galeria de imagens (`TaskImageGallery`, `ImageViewerModal`).

### 5.6. Anotações (`NotesView`, `NoteEditorSheet`)

- Organização em **pastas hierárquicas** (`note_folders` com `parentId`, drag-and-drop de notas e subpastas).
- Editor com barra de formatação Markdown (`NoteFormattingToolbar`, `RichMarkdownRenderer`), suporte a imagens redimensionáveis (`ImageResizeOverlay`), fixação (`isPinned`), cor e soft-delete para a Lixeira.

### 5.7. Compartilhamento & Colaboração (`worker/sharing.ts`, `src/lib/sharing.ts`)

- Compartilhamento de **listas/projetos** (`list_shares`) e **tarefas individuais** (`task_shares`) por e-mail.
- Fluxo de convites (`status`: `'pending' | 'accepted'`) e permissões (`role`: `'editor' | 'viewer'`; acesso efetivo `ShareAccessRole`: `'owner' | 'editor' | 'viewer'`).

### 5.8. Lixeira & Retenção (`src/utils/trash.ts`)

- Exclusão suave (`deletedAt`) para tarefas e notas.
- Retenção automática de **30 dias** (`TRASH_RETENTION_DAYS = 30`), com purga automática (`/api/sync/purge-trash`) ou esvaziamento manual (`/api/sync/empty-trash`).

### 5.9. Interações & TickTick Feel

- **Checkbox por Prioridade:**
  - `3 (Alta)`: Vermelho.
  - `2 (Média)`: Amarelo.
  - `1 (Baixa)`: Azul.
  - `0 (Nenhuma)`: Cinza.
- **Gestos de Swipe (Mobile):**
  - _Direita:_ Concluir tarefa (com Haptics).
  - _Esquerda:_ Abrir sheet de Triagem GTD (mover lista, alterar prioridade, data, lembretes e recorrência).

---

## 6. Diretrizes para Agentes de Código & Otimização de Velocidade ⚡

- **Zero Verificações Supérfluas (Economia Máxima de Latência & Tokens):**
  - ❌ **Proibido executar verificações de lint** (`npm run lint`, `eslint`, etc.).
  - ❌ **Proibido executar checagens de git desnecessárias** (`git status`, `git diff`, `git log`, etc.), a não ser que explicitamente pedido pelo usuário.
  - ❌ **Sem rodadas extras de ferramentas:** ler diretamente os arquivos necessários com paths exatos em vez de fazer buscas globais lentas.
- **Edições Cirúrgicas e Rápidas:**
  - Prefira sempre `edit_file` pontual em vez de reescrever arquivos extensos.
  - Modifique apenas o bloco de código estritamente necessário.
- **Respostas Diretas e Sem Enrolação:**
  - Seja conciso e direto ao ponto, reportando o que foi alterado sem redundâncias.
- **Tipagem & Integridade:**
  - Mantenha `strict: true` e preserve tipagens de domínio (`TaskStatus`, `TaskPriority`, `RecurrenceMode`, `ShareRole`, `ShareAccessRole`, `ShareStatus`, `ShareTargetType`).
  - Sempre utilize componentes customizados em vez de elementos nativos legados da web (`<select>`, `<input type="date">`, etc.).
- **Atomic Design Obrigatório (seção 4):**
  - Todo novo componente deve ser classificado na pasta correta (`atoms/`, `molecules/`, `organisms/`, `templates/`, `ui/`).
  - **Reutilizar antes de recriar:** busque componentes existentes e estenda via props.
