# Component Index

<!-- generated: run `node scripts/anti-slop/generate-component-index.mjs` to regenerate -->

Inventory of shared layouts, components, hooks, services, and utilities under `src/`. 677 files, 2037 exports.

> Rule of use: before creating any new component, hook, or utility, check this file first (see the `reuse-before-create` skill). When you add a shared abstraction, rerun the generator and fill in the "When to use" column.

## Layouts (11)

| File | Export | When to use |
|---|---|---|
| `renderer/src/components/chat/a2ui/catalog-layout.tsx` | `layoutComponents` | Layout and content entries of the app A2UI catalog. |
| `renderer/src/components/common/layout.tsx` | `Title` | One-line title in a row, card, or pane header. |
| `renderer/src/components/common/layout.tsx` | `MetaText` | Small muted line under a title or beside a row; `wrap` lets long text wrap. |
| `renderer/src/components/common/layout.tsx` | `Grow` | Takes the leftover width of a flex row and clips its content. |
| `renderer/src/components/common/layout.tsx` | `WrapText` | A flex child whose long text wraps instead of widening the row. |
| `renderer/src/components/common/layout.tsx` | `Stack` | Vertical stack; the 12px rhythm is the default. |
| `renderer/src/components/common/layout.tsx` | `PageColumn` | Full-height page column whose inner area owns the scrolling. |
| `renderer/src/components/common/layout.tsx` | `Row` | Inline group whose children sit side by side, vertically centred. |
| `renderer/src/components/tools/terminal-layout-store.ts` | `storedLayout` | Read a saved layout for a workspace, ignoring anything malformed. |
| `renderer/src/components/tools/terminal-layout-store.ts` | `rememberLayout` | Persist a workspace's groups for a reload or crash, if storage allows. |
| `renderer/src/stores/layout-store.ts` | `useLayoutStore` | Layout preferences that outlive a session but are not app data. |

## Components (320)

| File | Export | When to use |
|---|---|---|
| `renderer/src/App.tsx` | `App` | Render the application shell. |
| `renderer/src/components/activity/activity-list.tsx` | `ActivityList` | Show the active session's tool calls in the activity tab. |
| `renderer/src/components/agents/agent-avatar-dialog.tsx` | `AgentAvatarDialog` | Pick the icon style, role, and background for an agent avatar. |
| `renderer/src/components/agents/agent-definition.tsx` | `AgentDefinition` | Routing line, voice, method, output contract, and step budget for one agent. |
| `renderer/src/components/agents/agent-manager.tsx` | `AgentManager` | Manage the selected agent's profile and appearance. |
| `renderer/src/components/agents/agent-setup.tsx` | `AgentSetup` | Role, model slots, definition, and extra skills for one agent. |
| `renderer/src/components/agents/agent-skills.tsx` | `AgentSkills` | The additive skill packs an agent can turn on. |
| `renderer/src/components/agents/model-slot.tsx` | `ModelSlot` | One free/paid model slot: a model select plus a reset to the inherited default. |
| `renderer/src/components/chat/a2ui/a2ui-action-card.tsx` | `A2uiActionCard` | When to use: show one structured A2UI action in the transcript in place of |
| `renderer/src/components/chat/a2ui/a2ui-renderer.tsx` | `A2uiRenderer` | When to use: render A2UI v1.0 messages an agent sent through the render tool, |
| `renderer/src/components/chat/a2ui/a2ui-renderer.tsx` | `A2uiRendererProps` *(type)* | Props of the A2UI surface renderer. |
| `renderer/src/components/chat/a2ui/a2ui-tool-view.tsx` | `A2uiToolView` | When to use: render one validated A2UI render call from an agent's reply as |
| `renderer/src/components/chat/a2ui/catalog-field.tsx` | `FieldHeading` | When to use: show an A2UI field's optional label and description above the |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `toneClass` | Token class for a component tone, defaulting to the foreground colour. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `gapClass` | Token class for a layout gap. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `alignClass` | Token class for a flex alignment. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `justifyClass` | Token class for a flex distribution. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `renderChildren` | Render an A2UI child list through the surface's buildChild. Tokens coming |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `optionText` | Text for one resolved choice option, falling back to its value. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `optionDescription` | Description for one resolved choice option, when it is text. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `formatValue` | Format an arbitrary JSON value as text for stats, table cells and key/value rows. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `tonedClass` | Join an optional agent-provided tone into a class list. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `choiceOptionSchema` | Label/value option shared by pickers, radio groups, selects and chips. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `COMMON_PROPS` | Optional enum props shared by several catalog schemas. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `A2uiTone` *(type)* | Shared visual tones exposed by layout, text and data components. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `A2uiGap` *(type)* | Spacing steps shared by layout containers. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `A2uiAlign` *(type)* | Cross-axis alignment steps shared by Row, Column and Box. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `A2uiJustify` *(type)* | Main-axis distribution for Row. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `A2uiChildren` *(type)* | Child-list prop shape after the A2UI binder resolves it. |
| `renderer/src/components/chat/a2ui/catalog-kit.tsx` | `A2uiBuildChild` *(type)* | Render one resolved child id at an optional data-model path. |
| `renderer/src/components/chat/approval-card.tsx` | `ApprovalCard` | Ask the user to allow or deny a tool before it runs. |
| `renderer/src/components/chat/chat-pane.tsx` | `ChatPane` | Render the active session's turns and the composer. The transcript dims while |
| `renderer/src/components/chat/chat-participants.tsx` | `AddParticipantMenu` | The dashed row that opens a menu of candidates to add. |
| `renderer/src/components/chat/chat-participants.tsx` | `ChatParticipants` | One row per participant, with its model, host badge and model slot. |
| `renderer/src/components/chat/compaction-entry.tsx` | `CompactionEntry` | When to use: show a quiet compaction lifecycle entry in a transcript or context history. |
| `renderer/src/components/chat/compaction-entry.tsx` | `CompactionAnnouncer` | When to use: announce live lifecycle transitions once, without announcing history or deltas. |
| `renderer/src/components/chat/composer-attachments.tsx` | `ComposerAttachments` | The composer's attachment chips and reading status. Removing a chip moves |
| `renderer/src/components/chat/composer-error.tsx` | `ComposerError` | Show the last prompt error above the composer. |
| `renderer/src/components/chat/composer-hint.tsx` | `ComposerHint` | The keyboard hint under the composer, trimmed to what the session offers. |
| `renderer/src/components/chat/composer-input.tsx` | `ComposerInput` | The composer's input enclosure: mention menu, attachment chips, picker and input row. |
| `renderer/src/components/chat/composer.tsx` | `Composer` | Capture a prompt and submit it to the active session, or to a `#session`. |
| `renderer/src/components/chat/context-breakdown.tsx` | `ContextSection` | When to use: progressively disclose one divider-separated context diagnostics section. |
| `renderer/src/components/chat/context-breakdown.tsx` | `ContextMetrics` | When to use: render wrapping read-only diagnostics without narrow-width label collisions. |
| `renderer/src/components/chat/context-breakdown.tsx` | `ContextBreakdown` | When to use: inspect the window, prompt, buckets, cache and measured steps for a session. |
| `renderer/src/components/chat/context-budget-meter.tsx` | `ContextBudgetMeter` | When to use: show used context against the effective compaction or window budget. |
| `renderer/src/components/chat/context-drawer.tsx` | `ContextDrawer` | When to use: inspect session context usage and request compaction without leaving the conversation. |
| `renderer/src/components/chat/context-preview.tsx` | `ContextPreview` | When to use: peek at remaining session context, lifecycle and retained diagnostics without opening the drawer. |
| `renderer/src/components/chat/image-gallery.tsx` | `ImageGallery` | When to use: show one or several images in a transcript. Two or more flow as |
| `renderer/src/components/chat/image-lightbox.tsx` | `ImageLightbox` | When to use: show one image from a gallery across the window, with the rest of |
| `renderer/src/components/chat/image-lightbox.tsx` | `ImageLightboxProps` *(type)* | Props for the viewer; the gallery owns the state it shows. |
| `renderer/src/components/chat/linked-session.tsx` | `LinkedSession` | The linked-session bar above the composer. |
| `renderer/src/components/chat/markdown-image.tsx` | `MarkdownImage` | When to use: render an image a reply wrote as markdown. A relative path points |
| `renderer/src/components/chat/mention-menu.tsx` | `MentionMenu` | The `@`/`#` completion listbox above the composer. Keyboard is the textarea's. |
| `renderer/src/components/chat/pending-follow-up.tsx` | `PendingFollowUp` | One follow-up waiting on the running turn: the user's own message treatment, |
| `renderer/src/components/chat/question-tool-view.tsx` | `QuestionToolView` | Render the structured questions an agent asked through the `question` tool, |
| `renderer/src/components/chat/quote-button.tsx` | `QuoteButton` | Quote this reply into the composer. The header uses the quiet icon; the row |
| `renderer/src/components/chat/quote-button.tsx` | `QuoteTextButton` | Quote one question or passage from a reply into the composer. |
| `renderer/src/components/chat/reply-content.tsx` | `ReplyTextView` | When to use: render a reply's prose with image runs lifted out of the |
| `renderer/src/components/chat/reply-markdown.tsx` | `ReplyMarkdown` | Render one block of a reply's markdown with the chat's styling: section labels |
| `renderer/src/components/chat/session-config-panel.tsx` | `SessionConfigPanel` | When to use: change the active session's agents or models after it has |
| `renderer/src/components/chat/session-team-picker.tsx` | `SessionTeamPicker` | Pick a team for the active session: switch to an installed team or install |
| `renderer/src/components/chat/session-team-picker.tsx` | `PickerState` *(type)* | Per-session state for the team command picker, held above the panel mount. |
| `renderer/src/components/chat/session-team-picker.tsx` | `PatchPickerState` *(type)* | Applies a partial state change for one session's team picker. |
| `renderer/src/components/chat/speak-as-select.tsx` | `SpeakAsSelect` | When to use: pick a roster participant to answer the next message, beside the |
| `renderer/src/components/chat/tool-images.tsx` | `ToolImages` | When to use: show the images a tool produced inline in the transcript, so a |
| `renderer/src/components/chat/transcript.tsx` | `Transcript` | When to use: render one session's transcript, with the speaker headers, reply |
| `renderer/src/components/chat/turn-anchor-reveal.tsx` | `TurnAnchorReveal` | When to use: reveal the turn that spawned a thread, from inside the message |
| `renderer/src/components/chat/turn-diff.tsx` | `TurnDiff` | A reply's changes, expanded in the transcript: the file list and each patch |
| `renderer/src/components/chat/turn-view.tsx` | `TurnView` | Render the chat bubble made of the turns one speaker wrote. |
| `renderer/src/components/chat/user-message.tsx` | `UserMessage` | When to use: show a person's message, right-aligned with the words, any file |
| `renderer/src/components/common/background-swatches.tsx` | `BackgroundSwatches` | Swatches for transparent, preset, and custom avatar backgrounds. |
| `renderer/src/components/common/color-picker.tsx` | `ColorPicker` | A controlled colour picker: preset swatches, an optional transparent swatch and a |
| `renderer/src/components/common/create-dialog.tsx` | `CreateDialog` | Dialog chrome for "name it, then create it" flows. |
| `renderer/src/components/common/diff-view.tsx` | `DiffView` | A unified diff, read-only.  * @primitive Unified patch text with add/remove tinting. |
| `renderer/src/components/common/field-label.tsx` | `FieldLabel` | Small label used above compact form controls. |
| `renderer/src/components/common/hint-text.tsx` | `HintText` | Small status or hint line inside a pane. |
| `renderer/src/components/common/labeled-field.tsx` | `LabeledField` | A form control stacked under its field label. |
| `renderer/src/components/common/page-header.tsx` | `PageHeader` | The fixed page header used by the full-width views: sidebar toggle, title, |
| `renderer/src/components/common/search-field.tsx` | `SearchField` | Single-line search input with a clear action. |
| `renderer/src/components/common/select-field.tsx` | `SelectField` | The one app-level select: dark popup, optional search for long lists. |
| `renderer/src/components/common/select-field.tsx` | `SelectOption` *(type)* | One option in a select control. |
| `renderer/src/components/common/selection-quote.tsx` | `SelectionQuote` | Quote selected text from anywhere inside the wrapper into the composer: the |
| `renderer/src/components/common/toggle-switch.tsx` | `ToggleSwitch` | Accessible on/off switch used across settings. |
| `renderer/src/components/explorer/change-list.tsx` | `ChangeList` | The changed-file list: status letter and path, with its loading and empty states. |
| `renderer/src/components/explorer/explorer-view.tsx` | `ExplorerView` | Browse the active agent or chat workspace, switch to git's changed files, and |
| `renderer/src/components/explorer/file-actions.tsx` | `FileActions` | One-click work on the file in front of you: review it, explain it, or add |
| `renderer/src/components/explorer/file-open-actions.tsx` | `FileOpenActions` | When to use: offer Open and Open file location for the selected file in the |
| `renderer/src/components/explorer/file-open-actions.tsx` | `OsErrorLine` | The inline failure for one OS action, below the header or beside the tree. |
| `renderer/src/components/explorer/file-tree.tsx` | `FileTree` | Lazy workspace tree with a git view beside it: a folder asks for its children |
| `renderer/src/components/explorer/file-tree.tsx` | `ExplorerMode` *(type)* | The two things the explorer pane can show: the tree, or git's change list. |
| `renderer/src/components/explorer/file-viewer.tsx` | `FileViewer` | When to use: show the selected workspace file as Markdown with Rendered or |
| `renderer/src/components/explorer/pdf-pane.tsx` | `PdfPane` | When to use: the whole viewer pane for a selected PDF — the standard header |
| `renderer/src/components/explorer/row-menu.tsx` | `RowMenu` | When to use: give one tree row a context menu with only Open (files) and |
| `renderer/src/components/explorer/tree-rows.tsx` | `TreeRows` | Render the loaded part of the tree: rows, inline loading and inline errors. |
| `renderer/src/components/explorer/tree-rows.tsx` | `TreeDirs` *(type)* | The children loaded for one workspace folder. |
| `renderer/src/components/explorer/viewer-header.tsx` | `ViewerHeader` | The viewer's header: the path, one-click file work, and the view switch. |
| `renderer/src/components/harnesses/harness-notice.tsx` | `HarnessNotice` | App-wide non-modal notice for OpenCode harness health and updates. |
| `renderer/src/components/notifications/notification-stack.tsx` | `NotificationStack` | Fixed bottom-right stack for app-wide notices; the wrapper ignores pointer |
| `renderer/src/components/notifications/notification-stack.tsx` | `NoticeShell` | Non-modal notice surface that returns focus to the app shell when it unmounts |
| `renderer/src/components/projects/project-delete-dialog.tsx` | `ProjectDeleteDialog` | Delete a project and choose, in one place, what happens to its sessions and |
| `renderer/src/components/projects/project-delete-dialog.tsx` | `ProjectDeleteChoice` *(type)* | What to do with a project's sessions and schedules when it is deleted. |
| `renderer/src/components/projects/project-group.tsx` | `ProjectGroup` | A project folder with its root sessions underneath and management actions. |
| `renderer/src/components/projects/project-schedules.tsx` | `ProjectSchedules` | The schedules attached to one project, shown beneath its sessions. Rows are |
| `renderer/src/components/projects/projects-view.tsx` | `ProjectsView` | Project folders with their sessions, plus project management.  * @surface view.projects - Project folders, their sessions and management actions. |
| `renderer/src/components/schedules/cron-builder-field.tsx` | `CronBuilderField` | Human-friendly repeat controls that still produce one five-field cron. |
| `renderer/src/components/schedules/schedule-dialog.tsx` | `ScheduleDialog` | Create or edit a recurring schedule. |
| `renderer/src/components/schedules/schedule-estimate.tsx` | `ScheduleEstimate` | A pre-save projection of one schedule's cost, shown as muted meta text. |
| `renderer/src/components/schedules/schedule-fields.tsx` | `ScheduleFields` | The dialog's field stack, driven entirely by the form hook. |
| `renderer/src/components/schedules/schedule-fields.tsx` | `ScheduleForm` *(type)* | What the dialog renders from the form hook. |
| `renderer/src/components/schedules/schedule-log-dialog.tsx` | `ScheduleLogDialog` | The database-backed run log for one schedule: every run, its status, |
| `renderer/src/components/schedules/schedule-proposal-detail.tsx` | `ScheduleProposalDetail` | The selected proposal: name above every state, then who runs it, its cadence |
| `renderer/src/components/schedules/schedule-proposals-confirm.tsx` | `ScheduleProposalsConfirm` | The create or reject confirmation, naming the job and what it does. |
| `renderer/src/components/schedules/schedule-proposals-dialog.tsx` | `ScheduleProposalsDialog` | Review and decide one agent's proposed schedule: the pending queue beside the |
| `renderer/src/components/schedules/schedule-proposals-entry.tsx` | `ScheduleProposalsEntry` | The Schedules header's review entry: a counted Proposals button that opens |
| `renderer/src/components/schedules/schedule-proposals-list.tsx` | `ScheduleProposalsList` | The pending schedule proposals as a labelled list of native buttons, oldest |
| `renderer/src/components/schedules/schedule-proposals-list.tsx` | `ScheduleProposalsListProps` *(type)* | What the queue list needs to draw one row and its states. |
| `renderer/src/components/schedules/schedule-row.tsx` | `RelativeTime` | A relative time whose tooltip carries the absolute local time; the trigger |
| `renderer/src/components/schedules/schedule-row.tsx` | `ScheduleRow` | One schedule: name, enable switch, agent, cadence, run status, and actions. |
| `renderer/src/components/schedules/schedule-tool-convert.tsx` | `ScheduleToolConvert` | Turn an agent schedule into a tool schedule: the toolbox create form runs its |
| `renderer/src/components/schedules/schedule-tool-fields.tsx` | `ScheduleToolFields` | Tool picker and JSON input for a tool-backed schedule: search, category |
| `renderer/src/components/schedules/schedule-tool-inputs.tsx` | `ScheduleToolInputs` | The declared inputs of a tool: name, type, and whether it is required. |
| `renderer/src/components/schedules/schedules-manager.tsx` | `SchedulesManager` | The full schedules page: header, list, row actions, and dialogs. |
| `renderer/src/components/schedules/schedules-view.tsx` | `SchedulesView` | Schedules nav entry: a create action and a hint when there is no agent or |
| `renderer/src/components/settings/a2ui-settings.tsx` | `A2uiSettings` | Configure inline A2UI rendering, widget confidence and workspace guidance. |
| `renderer/src/components/settings/agent-settings.tsx` | `AgentSettings` | Roles, avatar styles, teams, and projects for the agent system. |
| `renderer/src/components/settings/agent-settings.tsx` | `AgentSection` *(type)* | The agent-system settings sections. |
| `renderer/src/components/settings/appearance-settings.tsx` | `AppearanceSettings` | Look and feel settings: the text sizes and highlight colour of agent reply |
| `renderer/src/components/settings/avatar-packs-settings.tsx` | `AvatarPacksSettings` | Enable or disable avatar styles, and choose the default style and background. |
| `renderer/src/components/settings/confirm-dialog.tsx` | `ConfirmDialog` | Confirm a destructive or discard action without leaving the current panel.  * @primitive Shared yes/no confirmation dialog. |
| `renderer/src/components/settings/detail-section.tsx` | `SettingsDetailSection` | Shared list/detail chrome for settings editors with discard and delete dialogs. |
| `renderer/src/components/settings/general-settings.tsx` | `GeneralSettings` | Read-only app and workspace settings. |
| `renderer/src/components/settings/google-workspace-mcp-dialog.tsx` | `GoogleWorkspaceMcpDialog` | The Google Workspace setup: credentials, products, and one gated apply. |
| `renderer/src/components/settings/harness-focus.tsx` | `focusHarnessPane` | Move focus to the OpenCode pane heading once Settings has rendered it. |
| `renderer/src/components/settings/harness-focus.tsx` | `HARNESS_SETTINGS_HEADING_ID` | Programmatic focus target for the OpenCode pane heading. |
| `renderer/src/components/settings/harness-settings.tsx` | `HarnessSettings` | OpenCode harness connection, version and update pane under Settings. |
| `renderer/src/components/settings/mcp-create-dialog.tsx` | `McpCreateDialog` | Name one MCP server, pick its transport, and give it the command or URL it |
| `renderer/src/components/settings/mcp-presets-section.tsx` | `McpPresets` | The shipped presets as switches, plus the last outcome. |
| `renderer/src/components/settings/mcp-server-rows.tsx` | `McpServerList` | When to use: list the app-owned servers with their live status, their write |
| `renderer/src/components/settings/mcp-server-rows.tsx` | `OpenCodeServers` | When to use: list the servers OpenCode installs globally, off through an override. |
| `renderer/src/components/settings/mcp-settings.tsx` | `McpSettings` | Settings tab for the MCP servers the app owns — enable them, add one, or apply |
| `renderer/src/components/settings/mcp-sign-in-code.tsx` | `useCodePrompt` | When to use: own the paste-code dialog of the MCP settings page — what it |
| `renderer/src/components/settings/mcp-sign-in-code.tsx` | `CodeResult` *(type)* | What the paste-code dialog settled on, for the flow that was waiting. |
| `renderer/src/components/settings/mcp-sign-in-code.tsx` | `CodePrompt` *(type)* | The attempt that is waiting for a pasted authorization code. |
| `renderer/src/components/settings/mcp-sign-in-code.tsx` | `CodePromptApi` *(type)* | What the page and its flows need from the code prompt. |
| `renderer/src/components/settings/mcp-sign-in-controls.tsx` | `SignInButton` | When to use: let one app-owned row open its server's sign-in in the browser. |
| `renderer/src/components/settings/mcp-sign-in-controls.tsx` | `SignInDetail` | When to use: show a row's open attempt — the wait, a link back to the browser, |
| `renderer/src/components/settings/mcp-sign-in-controls.tsx` | `SignInAll` | When to use: sign a preset's servers in one after another, or show how far |
| `renderer/src/components/settings/mcp-sign-in-dialog.tsx` | `McpSignInDialog` | Paste the authorization code an MCP OAuth provider returned. |
| `renderer/src/components/settings/mcp-sign-in-dialog.tsx` | `McpSignInDialogProps` *(type)* | What the paste-code dialog needs from the page. |
| `renderer/src/components/settings/mcp-sign-in-flow.tsx` | `useMcpSignIn` | When to use: drive MCP sign-in from the settings page — the attempt of one row, a |
| `renderer/src/components/settings/mcp-sign-in-flow.tsx` | `rowSignIn` | When to use: build the sign-in props for one server row. `attemptOnly` is set |
| `renderer/src/components/settings/mcp-sign-in-flow.tsx` | `MCP_SETTINGS_ID` | Where the page container waits for focus when no row or list is left. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `messageOf` | When to use: turn a thrown value into the sentence a status region shows. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `withoutRow` | When to use: drop the state of one row, keeping the same object when it had none. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `failureCopy` | When to use: turn a settled attempt that did not complete into the sentence |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `live` | When to use: check whether a flow may still write state and announce. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `targetScope` | When to use: a stable key for one bot or chat, so a stale prompt never submits. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `useAlive` | When to use: a flag the page clears on unmount, so late awaits write nothing. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `confirmSignedIn` | When to use: refresh the statuses of the page, then announce a finished sign-in. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `waitForAttempt` | When to use: poll one attempt every two seconds until it settles, expires, or |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `cancelAttempt` | Tell main to forget an attempt; best-effort, since it expires regardless. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `useAttemptToken` | When to use: hold the single attempt slot of the page while a flow is open, so no |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `MCP_SERVER_LIST_ID` | The id of the server list, the last place focus can land after a row goes. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `McpAuthTarget` *(type)* | The bot or chat whose MCP config an attempt belongs to. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `RowSignIn` *(type)* | What one row shows while its attempt is open, or after it failed. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `AllProgress` *(type)* | How many of the preset servers are signed in so far. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `RowSignInProps` *(type)* | What the sign-in controls of one row need. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `SignInDialog` *(type)* | The state of the paste-code dialog, rendered once per page. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `McpSignIn` *(type)* | What the MCP settings page gets from the sign-in hook. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `AttemptToken` *(type)* | The stop flag and pending poll sleep of one attempt. |
| `renderer/src/components/settings/mcp-sign-in.tsx` | `WaitOutcome` *(type)* | The settled state of an attempt, or that the page stopped waiting for it. |
| `renderer/src/components/settings/module-dialog.tsx` | `ModuleDialog` | Explain one module and let the user toggle it. |
| `renderer/src/components/settings/modules-settings.tsx` | `ModulesSettings` | Settings tab listing every bundled module and its toggle. |
| `renderer/src/components/settings/panel-flow.tsx` | `PanelFlow` | Show a list until an item is selected, then its detail. |
| `renderer/src/components/settings/panel-flow.tsx` | `DetailHeader` | Back control at the top of a detail panel; focuses itself on open. |
| `renderer/src/components/settings/project-browser.tsx` | `ProjectBrowser` | Project cards with a New project card first. |
| `renderer/src/components/settings/project-create-dialog.tsx` | `ProjectCreateDialog` | Name a new project and choose an existing or new folder. |
| `renderer/src/components/settings/project-editor.tsx` | `ProjectEditor` | Edit a project's name, brief, attached teams, and agents. |
| `renderer/src/components/settings/project-editor.tsx` | `ProjectPatch` *(type)* | The editable fields of a project. |
| `renderer/src/components/settings/projects-settings.tsx` | `ProjectsSettings` | Project folders: browse the cards, then edit one project at a time. |
| `renderer/src/components/settings/role-browser.tsx` | `RoleBrowser` | Search and filter the role cards, with a New role card first. |
| `renderer/src/components/settings/role-create-dialog.tsx` | `RoleCreateDialog` | Name a new role, then hand it to the editor. |
| `renderer/src/components/settings/role-editor.tsx` | `RoleEditor` | Edit one role and report whether it differs from the saved role. |
| `renderer/src/components/settings/role-editor.tsx` | `RolePatch` *(type)* | Editable role fields. |
| `renderer/src/components/settings/roles-settings.tsx` | `RolesSettings` | Role library: browse the grid, then edit one role at a time. |
| `renderer/src/components/settings/screen-settings.tsx` | `ScreenSettings` | Screen prompts for injection: detector switches, review thresholds and deterministic checks. |
| `renderer/src/components/settings/settings-cards.tsx` | `CardGrid` | Responsive grid for settings cards. |
| `renderer/src/components/settings/settings-cards.tsx` | `SettingsCard` | A settings card: a button that opens an item's detail panel, or a static |
| `renderer/src/components/settings/settings-cards.tsx` | `AddCard` | Dashed grid card that creates a new item. |
| `renderer/src/components/settings/settings-nav.tsx` | `SettingsNav` | Settings rail: top-level pages with the Harnesses and Agents sections in accordions. |
| `renderer/src/components/settings/settings-pane.tsx` | `SettingsPane` | Full-width settings surface, opened from the far-left cog. |
| `renderer/src/components/settings/settings-row.tsx` | `SettingsRow` | One settings preference: a label and detail on the left, its control on the |
| `renderer/src/components/settings/settings-section.tsx` | `SettingsSection` | Bordered section card shared by the settings pages: a title above a short |
| `renderer/src/components/settings/team-browser.tsx` | `TeamBrowser` | Shipped team presets, then your team cards with a New team card first. |
| `renderer/src/components/settings/team-editor.tsx` | `TeamEditor` | Edit a team's name, brief, and roster. |
| `renderer/src/components/settings/team-editor.tsx` | `TeamPatch` *(type)* | The editable fields of a team. |
| `renderer/src/components/settings/teams-settings.tsx` | `TeamsSettings` | Team presets: browse the cards, then edit one team at a time. |
| `renderer/src/components/settings/terminal-settings.tsx` | `TerminalSettings` | Choose the terminal palette and preview it; a failed write is visible. |
| `renderer/src/components/settings/updates-settings-rows.tsx` | `ValueRow` | Read-only label-and-value row that stacks below 480px. |
| `renderer/src/components/settings/updates-settings-rows.tsx` | `ErrorNote` | Inline danger alert with a localized primary message and optional technical detail. |
| `renderer/src/components/settings/updates-settings-rows.tsx` | `StatusRow` | Update status row with mapped text, progress, target version and error detail. |
| `renderer/src/components/settings/updates-settings-rows.tsx` | `ChannelRow` | Update-channel select row; saves immediately on change. |
| `renderer/src/components/settings/updates-settings-rows.tsx` | `AutoCheckRow` | Automatic update check switch row. |
| `renderer/src/components/settings/updates-settings-rows.tsx` | `IntervalRow` | Check-interval input row with a validated string draft. |
| `renderer/src/components/settings/updates-settings-rows.tsx` | `StatusView` *(type)* | Visible update status text, live announcement and supplemental detail. |
| `renderer/src/components/settings/updates-settings.tsx` | `UpdatesSettings` | Automatic update preferences and status, opened from Settings. |
| `renderer/src/components/shell/agent-avatar.tsx` | `AgentAvatar` | Agent identity: a role icon on a background, or the Agent_ mascot by default. |
| `renderer/src/components/shell/agent-avatar.tsx` | `OPEN_CODE_COLOR` | Neutral colour used for OpenCode agents. |
| `renderer/src/components/shell/agent-identity.tsx` | `AgentIdentity` | When to use: one agent's avatar and name as a single row, inside a sidebar |
| `renderer/src/components/shell/agent-identity.tsx` | `AgentLook` *(type)* | The fields one avatar row needs; a Bot or a ChatCandidate both satisfy it. |
| `renderer/src/components/shell/agent-picker.tsx` | `AgentPicker` | Change the active session's OpenCode agent. |
| `renderer/src/components/shell/agent-pill.tsx` | `AgentPill` | When to use: show and switch the active session's OpenCode agent from the top |
| `renderer/src/components/shell/agent-preset-picker.tsx` | `AgentPresetPicker` | Preset chooser for the create-agent dialog. |
| `renderer/src/components/shell/agents-view.tsx` | `AgentsView` | List the app agents for management and show OpenCode agents read-only.  * @surface view.agents - Roster of app agents and OpenCode agents. |
| `renderer/src/components/shell/app-notice.tsx` | `AppNotice` | When to use: show the app's one transient notice under the conversation tabs. |
| `renderer/src/components/shell/app-sidebar.tsx` | `AppSidebar` | Host the active view heading and its panel. |
| `renderer/src/components/shell/chat-participant-picker.tsx` | `ParticipantRow` | One roster line: identity, an optional detail line, controls, and trailing actions. |
| `renderer/src/components/shell/chat-participant-picker.tsx` | `RosterHeading` | The persistent column-heading bar above the roster rows; the action cell stays blank. |
| `renderer/src/components/shell/chat-participant-picker.tsx` | `RosterTable` | The roster viewport: heading and rows share one horizontal scroll surface and |
| `renderer/src/components/shell/chat-participant-picker.tsx` | `RosterParticipantRow` | One aligned roster line on the shared grid: identity, model, reasoning, status, action. |
| `renderer/src/components/shell/chat-participant-picker.tsx` | `ChatParticipantPicker` | Conversation roster: app agents and OpenCode agents, one paid slot per agent. |
| `renderer/src/components/shell/chat-participant-picker.tsx` | `ROSTER_GRID` | The shared roster grid: participant, model, reasoning, status, remove. |
| `renderer/src/components/shell/chat-workspace.tsx` | `ChatWorkspace` | Chat column plus the tools column and their shared edge handle. |
| `renderer/src/components/shell/column-handle.tsx` | `ColumnHandle` | One shared edge for a column: drag to resize, tab to show or hide it. |
| `renderer/src/components/shell/connection-badge.tsx` | `ConnectionBadge` | Show whether the OpenCode service is connected. |
| `renderer/src/components/shell/context-indicator.tsx` | `ContextIndicator` | When to use: open context diagnostics from a fixed-width session occupancy indicator. |
| `renderer/src/components/shell/create-agent-dialog.tsx` | `CreateAgentDialog` | Create a new agent with its own workspace. |
| `renderer/src/components/shell/model-control.tsx` | `ModelSelect` | The model picker alone, for callers that place model and reasoning in separate slots. |
| `renderer/src/components/shell/model-control.tsx` | `ReasoningSelect` | The reasoning picker alone, or nothing when the selected model has no |
| `renderer/src/components/shell/model-control.tsx` | `ModelControl` | A themed model picker with the model's reasoning variants beside it. |
| `renderer/src/components/shell/new-session-dialog.tsx` | `NewSessionDialog` | Choose one or many agents for a new conversation. |
| `renderer/src/components/shell/new-session-team.tsx` | `NewSessionTeam` | Shipped preset cards, then applied teams with a way to add more or clear. |
| `renderer/src/components/shell/new-session-team.tsx` | `NewSessionTeamProps` *(type)* | When to use: pick applied teams and install shipped team presets in the new-conversation composer. |
| `renderer/src/components/shell/review-action.tsx` | `ReviewAction` | Hover action that opens a session waiting for a review or an answer. |
| `renderer/src/components/shell/roster-multi-select.tsx` | `RosterMultiSelect` | When to use: attach a handful of named agents or teams to a record — an add |
| `renderer/src/components/shell/roster-multi-select.tsx` | `RosterOption` *(type)* | One attachable entry in a compact roster picker. |
| `renderer/src/components/shell/session-actions.tsx` | `SessionActions` | Offer rename, move, and delete actions for a session, plus the two fork |
| `renderer/src/components/shell/session-chip.tsx` | `TabChip` | One chip drawn as a physical tab: the shell behind, the button face on top. |
| `renderer/src/components/shell/session-chip.tsx` | `GroupChip` | The group chip between the root and its threads: it shows how many there are |
| `renderer/src/components/shell/session-delete-dialog.tsx` | `SessionDeleteDialog` | Confirm deleting a session, naming the transcript that goes with it and what |
| `renderer/src/components/shell/session-empty.tsx` | `SessionEmptyState` | Empty state for the sessions navigator, with a way out of active filters. |
| `renderer/src/components/shell/session-filter-panel.tsx` | `SessionFilterPanel` | Faceted filters for projects, agents, and session status. |
| `renderer/src/components/shell/session-filters.tsx` | `SessionFilters` | Search, faceted filters, sort, and new-session actions for the session list. |
| `renderer/src/components/shell/session-move-dialog.tsx` | `SessionMoveDialog` | Move a session to a project, keeping its transcript. |
| `renderer/src/components/shell/session-rename-dialog.tsx` | `SessionRenameDialog` | Edit a session's title, keeping the previous title until the dialog reopens. |
| `renderer/src/components/shell/session-row.tsx` | `SessionRow` | One root session row with its agent icon and hover actions. Threads are not |
| `renderer/src/components/shell/session-row.tsx` | `SessionRowList` | The root rows of a session column. Both columns show roots and only roots, so |
| `renderer/src/components/shell/session-tabs.tsx` | `SessionTabs` | The thread the active session belongs to: its root chip, a group chip with the |
| `renderer/src/components/shell/sessions-view.tsx` | `SessionsView` | Every session in one list, with its project, sort, and faceted filters.  * @surface view.sessions - Sessions with project subtitles, sorting, and filters. |
| `renderer/src/components/shell/sidebar-action-group.tsx` | `SidebarActionGroup` | A sidebar group holding one action, with an optional hint underneath. |
| `renderer/src/components/shell/sidebar-column-handle.tsx` | `SidebarColumnHandle` | The navigation column's shared resize edge and filing tab. |
| `renderer/src/components/shell/sidebar-nav.tsx` | `SidebarNav` | Far-left view nav for the sessions panel, VS Code style. |
| `renderer/src/components/shell/status-mark.tsx` | `StatusMark` | Priority-ordered attention or working indicator; renders at most one mark. |
| `renderer/src/components/shell/status-mark.tsx` | `SessionAttention` *(type)* | The one state worth surfacing on a session or project row, in priority order. |
| `renderer/src/components/shell/top-bar.tsx` | `TopBar` | The session name, run controls, and the settings toggle for this column. |
| `renderer/src/components/teams/team-create-dialog.tsx` | `TeamCreateDialog` | Name a new team, then hand it to the editor. A seed turns it into "save this |
| `renderer/src/components/teams/team-create-dialog.tsx` | `TeamSeed` *(type)* | Values a caller can prefill when saving an existing roster as a team. |
| `renderer/src/components/teams/team-preset-card.tsx` | `TeamPresetCard` | When to use: show a shipped team preset as a card, either with its settings |
| `renderer/src/components/teams/team-preset-card.tsx` | `PresetCardError` *(type)* | A card-local preset error: labelled fallback plus optional store detail. |
| `renderer/src/components/toolbox/toolbox-archive-dialog.tsx` | `ToolboxArchiveDialog` | The archive or restore confirmation, with its own pending and error state so |
| `renderer/src/components/toolbox/toolbox-code.tsx` | `ToolboxCode` | Read-only tool code, highlighted for its runtime. The content is a focusable, |
| `renderer/src/components/toolbox/toolbox-detail-states.tsx` | `ToolboxDetailStates` | The loading, missing and unreadable states both detail panes show. |
| `renderer/src/components/toolbox/toolbox-detail-states.tsx` | `ToolboxDetailBack` | The narrow-width Back control that returns from a detail pane to its list. |
| `renderer/src/components/toolbox/toolbox-detail-states.tsx` | `ToolboxDetailStatesCopy` *(type)* | The copy one detail pane uses for the shared loading and failure states. |
| `renderer/src/components/toolbox/toolbox-detail.tsx` | `Fact` | One manifest fact: a quiet term and its value. |
| `renderer/src/components/toolbox/toolbox-detail.tsx` | `Inputs` | Every declared input with its type, description, enum values and required mark. |
| `renderer/src/components/toolbox/toolbox-detail.tsx` | `ToolboxDetail` | The heading, manifest facts, inputs, code and run panel for one tool. |
| `renderer/src/components/toolbox/toolbox-dialog.tsx` | `ToolboxDialog` | One create/edit form for both modes. The id is derived from the name until |
| `renderer/src/components/toolbox/toolbox-form-fields.tsx` | `ToolboxFormFields` | The grouped create/edit fields, in the contract's order. |
| `renderer/src/components/toolbox/toolbox-form-fields.tsx` | `ToolSuggestions` *(type)* | The suggestions the reuse check offers; both are only shown for empty fields. |
| `renderer/src/components/toolbox/toolbox-list.tsx` | `ToolboxList` | Filters, the four list states, and the selectable rows. |
| `renderer/src/components/toolbox/toolbox-list.tsx` | `ToolboxFilterProps` *(type)* | The filter values and handlers the list and the page body share. |
| `renderer/src/components/toolbox/toolbox-list.tsx` | `ToolboxListProps` *(type)* | Everything the list renders and calls back with; the pane reuses it. |
| `renderer/src/components/toolbox/toolbox-manager.tsx` | `ToolboxWorkspace` | The Toolbox itself: list, detail, dialogs and focus, with no page header. |
| `renderer/src/components/toolbox/toolbox-manager.tsx` | `ToolboxManager` | The optional far-left shortcut view: the page header over the workspace. |
| `renderer/src/components/toolbox/toolbox-proposal-detail.tsx` | `ToolboxProposalDetail` | Everything a reviewer needs about one pending proposal: where it lands, the |
| `renderer/src/components/toolbox/toolbox-proposals-confirm.tsx` | `ToolboxProposalsConfirm` | The approve or reject confirmation, naming the proposal and what it writes. |
| `renderer/src/components/toolbox/toolbox-proposals-dialog.tsx` | `ToolboxProposalsDialog` | Review and decide one agent proposal: the pending queue beside the full |
| `renderer/src/components/toolbox/toolbox-proposals-list.tsx` | `ToolboxProposalsList` | The pending proposals as a labelled list of native buttons, oldest first. The |
| `renderer/src/components/toolbox/toolbox-run.tsx` | `ToolboxRun` | The explicit run action: validated JSON in, then the page-owned run state. |
| `renderer/src/components/toolbox/toolbox-settings.tsx` | `ToolboxSettings` | The Toolbox's home in Settings: a compact section header with the nav |
| `renderer/src/components/toolbox/toolbox-similar.tsx` | `ToolboxSimilar` | What the toolbox already has under this name: the matches, an Open action |
| `renderer/src/components/toolbox/toolbox-view.tsx` | `ToolboxView` | Toolbox nav entry: a New tool action that opens the create dialog shared |
| `renderer/src/components/tools/browser-pane.tsx` | `BrowserPane` | The built-in browser: a URL bar and history controls around a native view |
| `renderer/src/components/tools/empty-pane.tsx` | `EmptyPane` | Centered empty state shared by the tool panels: what this panel shows when it |
| `renderer/src/components/tools/mcp-pane.tsx` | `McpPane` | The MCP servers the active workspace's OpenCode config provides, with the |
| `renderer/src/components/tools/terminal-cwd-hint.tsx` | `TerminalCwdHint` | The floating path hint; portalled so the terminal cannot clip it. |
| `renderer/src/components/tools/terminal-exit-banner.tsx` | `TerminalExitBanner` | The quiet strip shown when the shell has ended, with a way to restart. |
| `renderer/src/components/tools/terminal-find-bar.tsx` | `TerminalFindBar` | The find row inside a terminal's toolbar: query, count, navigation. |
| `renderer/src/components/tools/terminal-group-close-dialog.tsx` | `TerminalGroupCloseDialog` | The three-way choice when closing a group with running shells. |
| `renderer/src/components/tools/terminal-group-tab.tsx` | `TerminalGroupTab` | One named, coloured group chip with its actions. |
| `renderer/src/components/tools/terminal-new-tab.tsx` | `TerminalNewTab` | The black, left-slanted plus chip; opens the terminal creation menu. |
| `renderer/src/components/tools/terminal-pane-area.tsx` | `TerminalPaneArea` | The measured pane grid for the active group. |
| `renderer/src/components/tools/terminal-pane-view.tsx` | `TerminalPaneView` | One pane in the active group: the selected terminal's bar and screen. |
| `renderer/src/components/tools/terminal-pane.tsx` | `TerminalPane` | The terminal tool: a strip of group chips and terminals over the active |
| `renderer/src/components/tools/terminal-path.tsx` | `TerminalPath` | The working-directory toggle and the full-path tooltip. The path eases open |
| `renderer/src/components/tools/terminal-rename-input.tsx` | `TerminalRenameInput` | The measured inline editor, rendered beside the tablist, never inside it. |
| `renderer/src/components/tools/terminal-strip-items.tsx` | `StripItems` | The top-level strip items in order. |
| `renderer/src/components/tools/terminal-strip-items.tsx` | `StripDock` | The right-hand dock: overflow, the + menu and the active tab remotes. |
| `renderer/src/components/tools/terminal-strip-surface.tsx` | `TerminalStripSurface` | The strip's outer frame; dropping a tab here detaches it from its group. |
| `renderer/src/components/tools/terminal-tab-menu.tsx` | `TerminalTabMenu` | The menu items a tab or a selection of tabs can act on. |
| `renderer/src/components/tools/terminal-tab-overflow.tsx` | `TerminalTabOverflow` | Pointer affordance for a strip that scrolls without a visible scrollbar. |
| `renderer/src/components/tools/terminal-tab-preview.tsx` | `TerminalTabPreview` | The floating scrollback peek under a hovered tab or group chip. |
| `renderer/src/components/tools/terminal-tab-remotes.tsx` | `TerminalTabRemotes` | Actions for the selected tab, exposed outside the tablist. They stay out of |
| `renderer/src/components/tools/terminal-tab.tsx` | `TerminalTab` | One closed or open terminal tab; the editor is a sibling of the tablist. |
| `renderer/src/components/tools/terminal-tabs.tsx` | `TerminalTabs` | The shared strip of group chips, child tabs and standalone tabs. |
| `renderer/src/components/tools/terminal-toolbar.tsx` | `TerminalToolbar` | One terminal bar: session name, working directory, and screen controls. |
| `renderer/src/components/tools/terminal-toolbar.tsx` | `TerminalScreenActions` *(type)* | The screen controls one tab's bar can offer. |
| `renderer/src/components/tools/terminal-toolbar.tsx` | `TerminalToolbarFind` *(type)* | The optional find toggle and its second row, owned by the terminal view. |
| `renderer/src/components/tools/terminal-view.tsx` | `TerminalView` | One tab's shell: the xterm screen, its bar, and the exit banner. It attaches |
| `renderer/src/components/tools/terminal-workspace-content.tsx` | `TerminalEmpty` | The empty state with its start button. |
| `renderer/src/components/tools/terminal-workspace-content.tsx` | `TerminalWorkspaceContent` | The alert and the empty state or active pane grid under the strip. |
| `renderer/src/components/tools/tool-panel.tsx` | `ToolPanel` | Resizable right-hand surface driven by the enabled tool panel modules. |
| `renderer/src/components/updates/update-progress.tsx` | `UpdateProgress` | Labelled automatic-update download progress track; indeterminate when percent is null. |
| `renderer/src/components/updates/update-toast.tsx` | `UpdateToast` | Persistent bottom-right automatic-update notification: download progress, |
| `renderer/src/components/viewer/image-view.tsx` | `ImageView` | An image served from a workspace URL. The overlay and toolbar slots are the |
| `renderer/src/components/viewer/media-view.tsx` | `VideoView` | A video from a workspace URL, with the same overlay seam as images. |
| `renderer/src/components/viewer/media-view.tsx` | `AudioView` | An audio file: a quiet card with the native transport. |
| `renderer/src/components/viewer/pdf-view.tsx` | `PdfView` | When to use: preview a workspace PDF as one centered page with page |
| `renderer/src/components/viewer/table-view.tsx` | `TableView` | A parsed CSV or TSV as a scrollable table with a sticky header. |

## Services (32)

| File | Export | When to use |
|---|---|---|
| `main/opencode/adapter/auth.ts` | `OpenCodeAuth` | Run an MCP server's OAuth sign-in as `opencode mcp auth <server>`. |
| `main/opencode/adapter/catalog.ts` | `OpenCodeCatalog` | Read models, agents and MCP servers for a workspace from OpenCode. |
| `main/opencode/adapter/compact.ts` | `compactSession` | Ask OpenCode to compact a session's history into one summary. |
| `main/opencode/adapter/compaction-state.ts` | `compactionState` | What became of one admitted compaction. The message may not exist yet when the |
| `main/opencode/adapter/connection.ts` | `OpenCodeConnection` | Discover or start the service and hold one authenticated client. |
| `main/opencode/adapter/connection.ts` | `Client` *(type)* | The generated OpenCode client type shared by the adapters. |
| `main/opencode/adapter/context-usage.ts` | `contextUsage` | When to use: read the active epoch's context occupancy and breakdown from |
| `main/opencode/adapter/decisions.ts` | `OpenCodeDecisionTransport` | When to use: the OpenCode-backed DecisionTransport. The local OpenCode |
| `main/opencode/adapter/diff.ts` | `sessionDiff` | The files a session changed between two snapshots. Without a range OpenCode |
| `main/opencode/adapter/directory-bridge.ts` | `withMcpBridges` | Wrap a port so every bridge's tools are registered for a session's directory |
| `main/opencode/adapter/directory-bridge.ts` | `DirectoryBridge` | Exposes one named set of tools to OpenCode with a client-MCP registration per |
| `main/opencode/adapter/events.ts` | `OpenCodeEvents` | Turn the OpenCode SSE stream into normalized app events. |
| `main/opencode/adapter/fork.ts` | `forkSession` | Fork a session, copying its history into a child that can run separately. |
| `main/opencode/adapter/inbox.ts` | `inbox` | Count the messages a session has queued but not delivered yet. |
| `main/opencode/adapter/inbox.ts` | `inboxMessages` | The user messages a session has queued but not delivered yet, oldest first. |
| `main/opencode/adapter/inbox.ts` | `setInboxDelivery` | Change one pending message's delivery mode. |
| `main/opencode/adapter/inbox.ts` | `compactionPending` | Whether a compaction is still queued for a session. The inbox lists work the |
| `main/opencode/adapter/inbox.ts` | `clearInbox` | Drop every message a session has queued but not delivered; returns how many. |
| `main/opencode/adapter/index.ts` | `createOpenCodeAdapters` | When to use: app composition — build the session port and the decision |
| `main/opencode/adapter/index.ts` | `createOpenCodeAdapter` | Compose the OpenCode adapters into the port the supervisor consumes. |
| `main/opencode/adapter/index.ts` | `OpenCodeAdapters` *(type)* | When to use: the OpenCode adapters sharing one connection — the session port and decision transport. |
| `main/opencode/adapter/instructions.ts` | `setInstruction` | Set one API-managed instruction entry on a session. |
| `main/opencode/adapter/mcp.ts` | `clientMcp` | Expose app-side tools to one session directory over client MCP, resolving |
| `main/opencode/adapter/move.ts` | `moveSession` | Move an existing session to another project directory. |
| `main/opencode/adapter/permissions.ts` | `OpenCodePermissions` | Answer pending tool-permission requests from the UI. |
| `main/opencode/adapter/ready-socket.ts` | `readySocket` | Wrap a WebSocket constructor so its instances report the first `tools/list` |
| `main/opencode/adapter/ready-socket.ts` | `readyWhenListed` | Build a socket whose first `tools/list` frame settles `ready`; a server that |
| `main/opencode/adapter/ready-socket.ts` | `ReadySocket` *(type)* | A socket constructor plus the signal that the server has asked for the tools. |
| `main/opencode/adapter/sessions.ts` | `sessionDirectory` | The session's own directory, which scopes its client-MCP tools. |
| `main/opencode/adapter/sessions.ts` | `sessionInfo` | Read the session metadata a failure recovery needs. |
| `main/opencode/adapter/sessions.ts` | `OpenCodeSessions` | Own session lifecycle, prompts, and model/agent switching. |
| `main/opencode/adapter/wait.ts` | `waitSession` | Resolve when a session's agent loop is idle, so work that was steered into it |

## Utils (56)

| File | Export | When to use |
|---|---|---|
| `renderer/src/lib/agent-icons.ts` | `agentIconFor` | Resolve an agent's icon to a bundled asset URL. |
| `renderer/src/lib/agent-icons.ts` | `AGENT_BACKGROUND_COLORS` | Background swatches offered by the avatar picker. |
| `renderer/src/lib/agent-icons.ts` | `AGENT_ICON_PACKS` | Every bundled style with its role-to-URL map, in menu order. |
| `renderer/src/lib/agent-icons.ts` | `AgentIconPack` *(type)* | One bundled icon style and the role assets it contains. |
| `renderer/src/lib/compaction.ts` | `matchPersistedCompaction` | When to use: find the persisted compaction turn a live operation stands for. |
| `renderer/src/lib/compaction.ts` | `visibleLiveCompaction` | When to use: pick the live compaction row the transcript should draw. A |
| `renderer/src/lib/compaction.ts` | `shadowedCompaction` | When to use: find the persisted running turn a live compaction supersedes, |
| `renderer/src/lib/delimited.ts` | `parseDelimited` | Split delimited text into cells, honouring quoted fields with embedded |
| `renderer/src/lib/delimited.ts` | `ParsedTable` *(type)* | One parsed table: the header row and the rows under it. |
| `renderer/src/lib/file-action.ts` | `canAutoComment` | Whether a language is code or a script whose files take comments. Markdown, |
| `renderer/src/lib/file-action.ts` | `actionsFor` | The actions that suit one file: review and explain always, auto-comment only |
| `renderer/src/lib/file-action.ts` | `FILE_ACTIONS` | The actions, in the order the viewer shows them. |
| `renderer/src/lib/file-action.ts` | `FileAction` *(type)* | What the file viewer can ask the open session to do with the file in front. |
| `renderer/src/lib/file-action.ts` | `FileActionSpec` *(type)* | One thing the viewer can ask the open session to do with the file in front. |
| `renderer/src/lib/file-kind.ts` | `extensionOf` | The extension a path ends with, lowercased, without the dot. |
| `renderer/src/lib/file-kind.ts` | `nameOf` | The file's own name, without its directory. |
| `renderer/src/lib/file-kind.ts` | `fileKind` | Which wrapper should show this file. |
| `renderer/src/lib/file-kind.ts` | `isMediaKind` | True for kinds the browser renders from a URL instead of decoded text. |
| `renderer/src/lib/file-kind.ts` | `tableDelimiter` | The delimiter a table file uses. |
| `renderer/src/lib/file-kind.ts` | `FileKind` *(type)* | The kind of preview a path asks for, chosen from its extension. |
| `renderer/src/lib/file-language.ts` | `languageForPath` | When to use: choose the Shiki language id for syntax highlighting; Markdown |
| `renderer/src/lib/file-url.ts` | `fileUrl` | The `agent-file://` URL for a workspace file, served as a stream by main. |
| `renderer/src/lib/file-url.ts` | `FileTarget` *(type)* | A workspace the file protocol can serve: exactly one of an agent or a chat, |
| `renderer/src/lib/pdf-scale.ts` | `clampZoomPercent` | Clamp an explicit zoom to the toolbar's range, rounded for display. |
| `renderer/src/lib/pdf-scale.ts` | `stepZoomPercent` | One zoom-button step from an explicit scale, bounded to the range. |
| `renderer/src/lib/pdf-scale.ts` | `fitScale` | The scale that fits one page across the available width, padding included. |
| `renderer/src/lib/pdf-scale.ts` | `backingSize` | Backing-store pixel size for a page at this scale and device pixel ratio. |
| `renderer/src/lib/pdf-scale.ts` | `canvasTooLarge` | True when a canvas backing store at these pixel sizes cannot render safely. |
| `renderer/src/lib/pdf-scale.ts` | `pageTarget` | The page a navigation key asks for, or null when the key is not a page key. |
| `renderer/src/lib/pdf-scale.ts` | `MIN_ZOOM_PERCENT` | The smallest zoom the PDF toolbar allows, in percent. |
| `renderer/src/lib/pdf-scale.ts` | `MAX_ZOOM_PERCENT` | The largest zoom the PDF toolbar allows, in percent. |
| `renderer/src/lib/pdf-scale.ts` | `ZOOM_STEP_PERCENT` | Each zoom button moves the scale by this many percentage points. |
| `renderer/src/lib/pdf-scale.ts` | `PAGE_AREA_PADDING_PX` | Padding around the page inside the PDF page area (`p-4`), both sides. |
| `renderer/src/lib/pdf-scale.ts` | `MAX_CANVAS_PIXELS` | Backing-store pixel cap; past this a canvas costs too much memory. |
| `renderer/src/lib/pdf-scale.ts` | `MAX_CANVAS_DIMENSION` | Backing-store side cap; Chromium refuses canvases wider or taller than this. |
| `renderer/src/lib/session-agent.ts` | `lastTurnAgent` | The OpenCode agent id the last assistant turn records, or nothing before the |
| `renderer/src/lib/session-agent.ts` | `readAgentChoices` | Chosen agent ids by session id, as saved on this machine. |
| `renderer/src/lib/session-agent.ts` | `writeAgentChoices` | Persist the chosen agent ids; memory still holds them if storage refuses. |
| `renderer/src/lib/session-agent.ts` | `currentAgentID` | The agent the active session is on: an explicit switch first, remembered |
| `renderer/src/lib/session-agent.ts` | `agentDisplayName` | The agent's display name from the catalogue, falling back to its id. |
| `renderer/src/lib/session-agent.ts` | `AGENT_CHOICES_KEY` | Where the last agent chosen for each session is remembered. |
| `renderer/src/lib/sidebar-width.ts` | `clampSidebarWidth` | Round and clamp a sidebar width to the range the layout can survive. |
| `renderer/src/lib/sidebar-width.ts` | `SIDEBAR_WIDTH_MIN` | The narrowest sidebar the session list and activity view stay usable at. |
| `renderer/src/lib/sidebar-width.ts` | `SIDEBAR_WIDTH_MAX` | The widest the sidebar can grow before it crowds the chat panes. |
| `renderer/src/lib/sidebar-width.ts` | `SIDEBAR_WIDTH_DEFAULT` | Initial sidebar width, and the value a double-click restores. |
| `renderer/src/lib/time.ts` | `relativeTime` | "in 5 minutes" / "2 hours ago" in the user's locale, from platform APIs only. |
| `renderer/src/lib/time.ts` | `useNow` | The current wall clock, refreshed on an interval so relative times stay |
| `renderer/src/lib/tool-width.ts` | `clampToolWidth` | Round and clamp a tools width to the range the layout can survive. |
| `renderer/src/lib/tool-width.ts` | `toolWidthWithNav` | The tools width when the navigation column opens again: a wide tools column |
| `renderer/src/lib/tool-width.ts` | `TOOL_WIDTH_MIN` | The narrowest the tools column stays usable at. |
| `renderer/src/lib/tool-width.ts` | `TOOL_WIDTH_MAX` | The widest the tools column can grow: enough room for a file viewer. |
| `renderer/src/lib/tool-width.ts` | `TOOL_NAV_COLLAPSE_AT` | Past this width the navigation column steps aside to give the tools room. |
| `renderer/src/lib/tool-width.ts` | `TOOL_WIDTH_DEFAULT` | Initial tools width, and the value a double-click restores. |
| `renderer/src/lib/view-options.ts` | `viewOptions` | What the header can switch between for this file, given its kind and status. |
| `renderer/src/lib/view-options.ts` | `Mode` *(type)* | Which body the viewer shows for the selected file. |
| `renderer/src/lib/view-options.ts` | `ViewOption` *(type)* | When to use: one switch chip in the file viewer header (Rendered, Source, Diff). |

## Types (1186)

| File | Export | When to use |
|---|---|---|
| `main/a2ui/bridge-tools.ts` | `buildA2uiTools` | Build the A2UI bridge tools: render, on-demand reference and optional chooser. |
| `main/a2ui/bridge-tools.ts` | `A2uiSurfaceSink` *(type)* | Receives each validated render call for the session that issued it. |
| `main/a2ui/choose.ts` | `createA2uiChooser` | When to use: construct the Jev-backed A2UI widget chooser used by the |
| `main/a2ui/choose.ts` | `A2uiChooseInput` *(type)* | One short description of what a reply needs to show. |
| `main/a2ui/choose.ts` | `A2uiChooseReason` *(type)* | Why Jev accepted or declined an A2UI widget. |
| `main/a2ui/choose.ts` | `A2uiChooseResult` *(type)* | Typed result returned to the agent by the A2UI widget-chooser tool. |
| `main/a2ui/choose.ts` | `A2uiChooser` *(type)* | The seam the A2UI bridge uses to ask whether and how to present a reply. |
| `main/a2ui/service.ts` | `A2uiService` | Main-process feed for A2UI surfaces and actions. The bridge records every |
| `main/a2ui/service.ts` | `A2uiPromptSender` *(type)* | Sends one prompt to the session that owns an A2UI surface. |
| `main/a2ui/service.ts` | `A2uiNotifier` *(type)* | Pushes an A2UI feed change to the renderer. |
| `main/background.ts` | `BackgroundService` | The opt-in background shell: while the tray preference is on, closing the |
| `main/background.ts` | `BackgroundHooks` *(type)* | What the tray needs from the app shell. |
| `main/bots/registry.ts` | `BotRegistry` | Store and create bots, and keep every bot workspace scaffolded. |
| `main/bots/registry.ts` | `BotPatch` *(type)* | A partial update to an agent profile. |
| `main/bridges.ts` | `createMcpBridges` | When to use: constructing the client-MCP bridges and the port that routes |
| `main/bridges.ts` | `McpBridgeSet` *(type)* | When to use: the client-MCP bridges and port produced by main composition. |
| `main/browser/bridge-tools.ts` | `buildBrowserTools` | When to use: the browser client-MCP bridge — the tiered tools exposed to |
| `main/browser/bridge-tools.ts` | `BrowserToolkit` *(type)* | What the browser tools drive; one BrowserSession implements it and tests fake it. |
| `main/browser/bridge-tools.ts` | `BrowserToolkitResolver` *(type)* | When to use: the browser bridge picks the toolkit for the call's OpenCode session. |
| `main/browser/contracts.ts` | `BrowserContentsLike` *(type)* | The slice of Electron.WebContents the browser service drives; faked in tests. |
| `main/browser/contracts.ts` | `BrowserViewHandle` *(type)* | One hosted browser view, wrapped so the service never imports Electron at runtime. |
| `main/browser/drive-guard.ts` | `validateDriveAnswers` | When to use: the validator passed to DecisionService.decideGuarded for |
| `main/browser/drive-guard.ts` | `DriveGuardComponent` *(type)* | When to use: one observed component as drive passes it to the decision guard. |
| `main/browser/drive-guard.ts` | `DriveGuard` *(type)* | When to use: the deterministic policy drive attaches to each decision call. |
| `main/browser/drive.ts` | `createDriveDecider` | When to use: the guarded DriveDecide port for driveTask. It stops on a |
| `main/browser/drive.ts` | `runDriveTask` | When to use: running a browser drive goal through the app's decision service; |
| `main/browser/drive.ts` | `createBrowserToolkit` | When to use: app composition — adapt one BrowserService session to the bridge |
| `main/browser/drive.ts` | `DriveDecisionSource` *(type)* | The slice of DecisionService drive needs; tests pass a fake decideGuarded. |
| `main/browser/human.ts` | `BrowserHumanDesk` | When to use: the browser's human-in-the-loop lifecycle — one pending request |
| `main/browser/human.ts` | `BrowserHumanAlert` *(type)* | How the app summons and alerts the person while a request is pending. |
| `main/browser/human.ts` | `BrowserHumanDeskOptions` *(type)* | What the desk needs from the service: a clock and a state-change hook. |
| `main/browser/kit.ts` | `createBrowserKit` | When to use: a created browser view — build the humanised pointer/keyboard, |
| `main/browser/kit.ts` | `BrowserKit` *(type)* | The Hypagon automation stack bound to one browser view. |
| `main/browser/kit.ts` | `BrowserKitDeps` *(type)* | What the host needs from the running app when it builds a kit. |
| `main/browser/memory.ts` | `DEFAULT_BROWSER_MEMORY_POLICY` | Default idle policy: throttle after 60s, discard after 15min, keep active + 4 hidden. |
| `main/browser/memory.ts` | `BrowserMemoryPolicy` | When to use: the embedded browser manager — throttle hidden idle views, |
| `main/browser/memory.ts` | `BrowserActivity` *(type)* | Live activity facts the browser memory policy reads from one session. |
| `main/browser/memory.ts` | `BrowserMemoryTarget` *(type)* | What the memory policy may inspect or change on one browser session. |
| `main/browser/memory.ts` | `BrowserMemoryOptions` *(type)* | Timing and LRU knobs for one BrowserMemoryPolicy instance. |
| `main/browser/screen.ts` | `screenBrowserContent` | When to use: screening text a browser tool is about to return and getting the |
| `main/browser/screen.ts` | `screenText` | When to use: joining untrusted text fields (title and body) into the one string a browser tool screens. |
| `main/browser/screen.ts` | `withScreenReport` | When to use: attaching a screen report to a browser tool payload without changing it when screening is off. |
| `main/browser/screen.ts` | `BrowserScreen` *(type)* | When to use: the browser bridge's view of the screen service, injected so browser tests fake it. |
| `main/browser/screen.ts` | `ScreenableBrowser` *(type)* | When to use: the minimal browser shape needed to read the current URL for screen provenance. |
| `main/browser/service.ts` | `BrowserService` | When to use: the app's embedded browser manager — keeps one independent |
| `main/browser/service.ts` | `BrowserServiceDeps` *(type)* | What the service needs from the app; the Electron view and automation kit are injected. |
| `main/browser/service.ts` | `BrowserServiceHooks` *(type)* | Push and desktop-alert hooks wired once the main window exists. |
| `main/browser/session.ts` | `BrowserSession` | When to use: one agent session's embedded browser — owns its native view, |
| `main/browser/session.ts` | `BrowserSessionDeps` *(type)* | What one session's browser needs from the app; views and automation kits are injected. |
| `main/browser/tool-inputs.ts` | `readObserveOptions` | When to use: browser_observe handler — validate args into SDK ObserveOptions. |
| `main/browser/tool-inputs.ts` | `readFindOptions` | When to use: browser_find handler — validate args into SDK FindOptions. |
| `main/browser/tool-inputs.ts` | `readActOptions` | When to use: browser_act handler — validate args into SDK ActOptions. |
| `main/browser/tool-inputs.ts` | `readScreenshotOptions` | When to use: browser_screenshot handler — validate plain or Set-of-Marks options. |
| `main/browser/tool-inputs.ts` | `readSnapshotOptions` | When to use: browser_snapshot handler — validate format, settle time and shadow option. |
| `main/browser/tool-inputs.ts` | `readPressKey` | When to use: browser_press_key handler — read the key name. |
| `main/browser/tool-inputs.ts` | `readEvaluateScript` | When to use: browser_evaluate_javascript handler — read the script string. |
| `main/browser/tool-inputs.ts` | `readRequestHumanOptions` | When to use: browser_request_human handler — validate reason, timeout and alert flag. |
| `main/browser/tool-inputs.ts` | `NAVIGATE_INPUT` | When to use: browser_navigate input schema. |
| `main/browser/tool-inputs.ts` | `OBSERVE_INPUT` | When to use: browser_observe input schema. |
| `main/browser/tool-inputs.ts` | `ACT_INPUT` | When to use: browser_act input schema. |
| `main/browser/tool-inputs.ts` | `FIND_INPUT` | When to use: browser_find input schema. |
| `main/browser/tool-inputs.ts` | `HISTORY_INPUT` | When to use: browser_history input schema. |
| `main/browser/tool-inputs.ts` | `SCREENSHOT_INPUT` | When to use: browser_screenshot input schema. |
| `main/browser/tool-inputs.ts` | `SNAPSHOT_INPUT` | When to use: browser_snapshot input schema. |
| `main/browser/tool-inputs.ts` | `PRESS_KEY_INPUT` | When to use: browser_press_key input schema. |
| `main/browser/tool-inputs.ts` | `EVALUATE_INPUT` | When to use: browser_evaluate_javascript input schema. |
| `main/browser/tool-inputs.ts` | `REQUEST_HUMAN_INPUT` | When to use: browser_request_human input schema. |
| `main/browser/tool-inputs.ts` | `ScreenshotOptions` *(type)* | What a screenshot call asks for: plain PNG, or a Set-of-Marks capture. |
| `main/browser/tool-inputs.ts` | `SnapshotOptions` *(type)* | What a rendered snapshot call asks for. |
| `main/browser/tool-results.ts` | `trimText` | Cut text to a character budget and mark that it was shortened. |
| `main/browser/tool-results.ts` | `observePayload` | When to use: browser_observe handler — project the SDK read into a bounded JSON payload. |
| `main/browser/tool-results.ts` | `findPayload` | When to use: browser_find handler — project the SDK find result into a bounded payload. |
| `main/browser/tool-results.ts` | `markRows` | When to use: screenshot Set-of-Marks replies — drop geometry and keep act-relevant fields. |
| `main/browser/tool-results.ts` | `marksText` | Format marks as the compact one-line-per-mark table shown to the model. |
| `main/browser/tool-results.ts` | `snapshotPayload` | When to use: browser_snapshot handler — bound the rendered content and name its format. |
| `main/browser/tool-results.ts` | `evalPayload` | When to use: browser_evaluate_javascript handler — make any page value JSON-safe and bounded. |
| `main/browser/tool-results.ts` | `BrowserMarkRow` *(type)* | One compact Set-of-Marks row suitable for JSON tool output. |
| `main/browser/wiring.ts` | `createBrowserWiring` | When to use: constructing the embedded browser, the screen service and the |
| `main/browser/wiring.ts` | `withBrowserSessionTeardown` | When to use: wrapping the OpenCode port so every session-removal path |
| `main/browser/wiring.ts` | `BrowserWiring` *(type)* | When to use: the browser service, screen service and browser bridge wired together for main composition. |
| `main/channel-data.ts` | `migrateLegacyDataFolder` | When to use: stable startup before the single-instance lock. Moves the old |
| `main/channel-data.ts` | `LEGACY_DATA_FOLDER` | Legacy data folder name used before the Agent_ rename. |
| `main/channel-data.ts` | `MigrationResult` *(type)* | Outcome of attempting to move the legacy bot-factory data folder. |
| `main/chats/adopt.ts` | `adoptIntoEmptyProject` | When to use: move a session into a project that has no agent of its own. The |
| `main/chats/adopt.ts` | `AdoptDeps` *(type)* | What adopting a session needs; passed in so this stays a plain function. |
| `main/chats/agent-names.ts` | `sessionAgentNames` | Friendly names for one session's workspace agents, keyed by agent id: |
| `main/chats/agent-names.ts` | `applyAgentNames` | Replace catalogue names that only repeat an agent id with their friendly name. |
| `main/chats/agent-names.ts` | `AgentNameSources` *(type)* | Lookups that turn a workspace agent id into the name people know it by. |
| `main/chats/convert.ts` | `convertSession` | Give a one-agent session a roster: create its own workspace, move the live |
| `main/chats/convert.ts` | `ConvertDeps` *(type)* | What a session conversion needs: the same pieces the chat runner holds. |
| `main/chats/paid-fallback.ts` | `PaidFallback` | When a free model hits its quota or rate limit and the user opted in, move the |
| `main/chats/paid-fallback.ts` | `PaidFallbackDeps` *(type)* | Everything paid fallback reads or writes, injectable for its tests. |
| `main/chats/registry.ts` | `chatHandle` | Turn a display name into the handle and file stem used for delegation. |
| `main/chats/registry.ts` | `buildChatDocument` | The AGENTS.md brief that tells the coordinator who it can delegate to. |
| `main/chats/registry.ts` | `buildParticipantAgent` | The managed agent file that makes an app agent callable from the chat. |
| `main/chats/registry.ts` | `ChatRegistry` | Store chats and materialise their workspace into callable agents. |
| `main/chats/registry.ts` | `RosterMeta` *(type)* | Record fields a roster replacement can set alongside the participants. |
| `main/chats/registry.ts` | `ResolvedParticipant` *(type)* | One participant plus the body its subagent file should carry. |
| `main/chats/runner-setup.ts` | `createChatRunner` | When to use: app startup — build the one ChatRunner with its real dependencies. |
| `main/chats/runner-setup.ts` | `ChatRunnerDeps` *(type)* | When to use: composition wiring the chat runner to the registries, settings, port and chat folders. |
| `main/chats/switch-team.ts` | `switchTeam` | Switch a session to a team. A chat has its roster and brief replaced in |
| `main/chats/switch-team.ts` | `SwitchTeamDeps` *(type)* | Everything switching a session's team needs. |
| `main/composition.ts` | `createServices` | Construct the main-process services once at app startup. |
| `main/composition.ts` | `Services` *(type)* | The wired services that IPC and the supervisor depend on. |
| `main/computer/provider.ts` | `FileCapability` *(type)* | Read-only file access exposed to the workspace pane. |
| `main/computer/provider.ts` | `OsFileApi` *(type)* | The OS file calls only the main process may make. |
| `main/computer/provider.ts` | `ComputerCapabilities` *(type)* | Describe what a computer backend can currently do. |
| `main/computer/provider.ts` | `ComputerProvider` *(type)* | The seam for a bot computer; v1 implements the workspace only. |
| `main/core.ts` | `createCore` | The settings store, folder layout and registries every other service depends on. |
| `main/core.ts` | `Core` *(type)* | The core objects every other service is wired from. Names match `Services` |
| `main/credentials/store.ts` | `CredentialStore` | When to use: fall back to an app-stored OAuth client when the env vars a |
| `main/credentials/store.ts` | `SecretCipher` *(type)* | Encryption the store needs; injected so tests need no Electron. |
| `main/decisions/answers.ts` | `DecisionChoiceAnswer` *(type)* | When to use: reading a choice answer's winner, distribution and confidence. |
| `main/decisions/answers.ts` | `DecisionPredicateAnswer` *(type)* | When to use: reading a predicate answer's probability and 0.5-threshold verdict. |
| `main/decisions/answers.ts` | `DecisionScoreAnswer` *(type)* | When to use: reading a score answer's value and graded distribution. |
| `main/decisions/answers.ts` | `DecisionAnswer` *(type)* | When to use: consuming any normalized answer from DecisionService. |
| `main/decisions/answers.ts` | `DecisionUsage` *(type)* | When to use: reporting token usage and cost of one decision call. |
| `main/decisions/guard.ts` | `gateDecision` | When to use: a precheck boundary (CAPTCHA or age wall) stopping a guarded decision for a human. |
| `main/decisions/guard.ts` | `runGuardedDecision` | When to use: asking a decision and removing each option a deterministic |
| `main/decisions/guard.ts` | `GuardDecisionDeps` *(type)* | When to use: the inputs to one guarded decision loop; the service supplies ask and clock. |
| `main/decisions/port.ts` | `DecisionTransportCall` *(type)* | When to use: one provider call DecisionService makes for a specific model. |
| `main/decisions/port.ts` | `DecisionTransportResult` *(type)* | When to use: the normalized answers and usage a provider transport returns. |
| `main/decisions/port.ts` | `DecisionTransport` *(type)* | When to use: the provider seam DecisionService depends on. OpenCode's local |
| `main/decisions/questions.ts` | `buildDecisionInput` | When to use: turning a request's state, input and instructions into wire input blocks. |
| `main/decisions/questions.ts` | `toWireQuestions` | When to use: converting canonical typed questions to the OpenCode decision request array. |
| `main/decisions/questions.ts` | `normalizeDecisionAnswers` | When to use: turning a raw provider decision response into named typed answers and usage. |
| `main/decisions/questions.ts` | `DecisionWireQuestion` *(type)* | When to use: one question in the OpenCode decision wire shape (typed array with names). |
| `main/decisions/questions.ts` | `NormalizedDecision` *(type)* | When to use: the normalized answers and usage returned by a provider transport. |
| `main/decisions/service.ts` | `DEFAULT_DECISION_MODELS` | When to use: the free-first decision model cascade used when a request names no model. |
| `main/decisions/service.ts` | `DecisionService` | When to use: the one main-process entry point for decision models. Any |
| `main/decisions/service.ts` | `DecisionServiceDeps` *(type)* | When to use: constructing the app's one DecisionService, or faking its transport in tests. |
| `main/decisions/types.ts` | `DecisionFailureCode` *(type)* | When to use: classifying why a decision call or guard stopped. |
| `main/decisions/types.ts` | `DecisionChoiceQuestion` *(type)* | When to use: offering a fixed set of labelled options, such as which next |
| `main/decisions/types.ts` | `DecisionPredicateQuestion` *(type)* | When to use: a yes/no question; `noul` is accepted as TypeSafe's alias of `predicate`. |
| `main/decisions/types.ts` | `DecisionScoreQuestion` *(type)* | When to use: asking for a graded score over named levels. |
| `main/decisions/types.ts` | `DecisionQuestion` *(type)* | When to use: one typed question in a universal decision request. |
| `main/decisions/types.ts` | `DecisionQuestions` *(type)* | When to use: the questions of one decision, keyed by the answer id the caller reads. |
| `main/decisions/types.ts` | `DecisionInput` *(type)* | When to use: supplying model input as text, JSON state or a file block. |
| `main/decisions/types.ts` | `DecisionError` *(type)* | When to use: reading the typed failure of a decision call that did not answer. |
| `main/decisions/types.ts` | `DecisionResult` *(type)* | When to use: the raw result of DecisionService.decide; inspect ok before reading answers. |
| `main/decisions/types.ts` | `DecisionGate` *(type)* | When to use: a boundary that stops a decision before any model is asked, such as a CAPTCHA. |
| `main/decisions/types.ts` | `DecisionRequest` *(type)* | When to use: calling DecisionService.decide for any feature that needs a typed choice. |
| `main/decisions/types.ts` | `GuardRejection` *(type)* | When to use: naming the question and option a deterministic validator rejected. |
| `main/decisions/types.ts` | `DecisionValidator` *(type)* | When to use: checking answers deterministically before they are accepted or eliminated. |
| `main/decisions/types.ts` | `DecisionPrecheck` *(type)* | When to use: stopping on a sensitive boundary before paying for a model call. |
| `main/decisions/types.ts` | `GuardedDecision` *(type)* | When to use: reading a guarded decision; accepted is true only when the validator agreed. |
| `main/decisions/types.ts` | `GuardedDecisionRequest` *(type)* | When to use: running a guarded decision with a caller validator and retry budget. |
| `main/harness/service.ts` | `HarnessService` | When to use: Settings > Harnesses and the app-wide OpenCode notice. Probes the |
| `main/harness/service.ts` | `HarnessServiceDeps` *(type)* | Boundaries the harness service uses to probe and update OpenCode. |
| `main/mcp/bridge.ts` | `enabledMcpRows` | When to use: an agent asks which MCP servers it can reach. Only enabled |
| `main/mcp/bridge.ts` | `McpBridge` | Exposes a read-only MCP lookup to OpenCode beside the Toolbox and schedule |
| `main/mcp/bridge.ts` | `McpLookupRow` *(type)* | One MCP server as the lookup tool reports it. |
| `main/mcp/broker/broker.ts` | `McpBroker` | When to use: own the OAuth and tokens for remote MCP servers, so OpenCode only |
| `main/mcp/broker/broker.ts` | `BrokerServer` *(type)* | One server the broker will authorise and serve. |
| `main/mcp/broker/broker.ts` | `BrokerDeps` *(type)* | What the broker needs from the app. |
| `main/mcp/broker/loopback.ts` | `openLoopback` | When to use: receive the authorization code from a consent page. The listener |
| `main/mcp/broker/loopback.ts` | `createState` | A fresh state value, compared when the browser returns. |
| `main/mcp/broker/loopback.ts` | `Loopback` *(type)* | A loopback listener waiting for one authorization code. |
| `main/mcp/broker/loopback.ts` | `LoopbackOptions` *(type)* | Where the listener binds, and which host it advertises in the redirect. |
| `main/mcp/broker/pkce.ts` | `createPkce` | When to use: make the verifier and its S256 challenge for one authorize. |
| `main/mcp/broker/pkce.ts` | `challengeOf` | When to use: derive the S256 challenge of a verifier, which PKCE requires. |
| `main/mcp/broker/pkce.ts` | `authorizeUrl` | When to use: build the consent page for one server. `access_type=offline` and |
| `main/mcp/broker/pkce.ts` | `exchangeCode` | When to use: turn the code from the loopback callback into tokens. |
| `main/mcp/broker/pkce.ts` | `refreshTokens` | When to use: trade a stored refresh token for a new access token. |
| `main/mcp/broker/pkce.ts` | `GOOGLE_OAUTH` | Google's authorization and token endpoints. |
| `main/mcp/broker/pkce.ts` | `TokenRequestError` | A token request the provider refused, carrying what it said about why. |
| `main/mcp/broker/pkce.ts` | `BrokerTokens` *(type)* | What one authorize round produces for a server. |
| `main/mcp/broker/pkce.ts` | `PkcePair` *(type)* | A PKCE pair; the verifier never leaves this process. |
| `main/mcp/broker/pkce.ts` | `AuthorizeInput` *(type)* | A request to build a consent page for one server. |
| `main/mcp/broker/pkce.ts` | `ExchangeInput` *(type)* | A code-for-token exchange, or a refresh, at the token endpoint. |
| `main/mcp/broker/pkce.ts` | `TokenDeps` *(type)* | Dependencies a caller can replace in a test. |
| `main/mcp/broker/proxy.ts` | `PROXY_KEY_HEADER` | The header the workspace config carries, so only the app's own client reaches the proxy. |
| `main/mcp/broker/proxy.ts` | `BrokerProxy` | When to use: give OpenCode an authorised endpoint for a remote MCP server |
| `main/mcp/broker/proxy.ts` | `ProxyRoute` *(type)* | One server the proxy will forward, identified by the path in its URL. |
| `main/mcp/broker/proxy.ts` | `ProxyDeps` *(type)* | What the proxy needs from the broker. |
| `main/mcp/broker/refresh-store.ts` | `RefreshTokenStore` | When to use: keep one MCP server's refresh token between runs. The token is |
| `main/mcp/broker/refresh-store.ts` | `RefreshCipher` *(type)* | Encryption the store needs; injected so tests need no Electron. |
| `main/mcp/broker/service.ts` | `brokerRoutes` | The proxy routes for one preset: every server that authenticates gets a path, |
| `main/mcp/broker/service.ts` | `secretForClient` | When to use: take the secret for the client in use, refusing one saved for a |
| `main/mcp/broker/service.ts` | `ensureTray` | When to use: after a brokered server is authorised, keep the app running in the |
| `main/mcp/broker/service.ts` | `GOOGLE_PRESET_ID` | The preset whose servers the broker fronts. |
| `main/mcp/broker/service.ts` | `GOOGLE_CREDENTIAL_ID` | The stored credential holding this preset's client id and, if given, secret. |
| `main/mcp/broker/service.ts` | `McpBrokerService` | When to use: run the token broker inside the app, so a Google sign-in happens |
| `main/mcp/broker/service.ts` | `BrokerStatus` *(type)* | Whether a server is authorised, and when its access token stops working. |
| `main/mcp/broker/service.ts` | `BrokerServiceDeps` *(type)* | Everything the broker needs, injected so it runs without Electron in a test. |
| `main/mcp/materialize.ts` | `writeMcpConfig` | Write the app's enabled MCP servers, and a `disabled` override per discovered |
| `main/mcp/materialize.ts` | `BrokeredRoute` *(type)* | A brokered server as the config needs it: the proxy URL and its caller key. |
| `main/mcp/materialize.ts` | `BrokeredResolve` *(type)* | Resolves a server name to its proxy route; null when it is not brokered. |
| `main/opencode/normalize/inbox.ts` | `toDelivery` | Delivery mode an inbox payload carries; steering is the server default. |
| `main/opencode/normalize/inbox.ts` | `promptFileNames` | Names of the files carried by a prompt payload, when any. |
| `main/opencode/normalize/inbox.ts` | `pendingContent` | Project an inbox item's content; null for non-user work like compaction. |
| `main/opencode/normalize/inbox.ts` | `toPendingMessage` | Project a persisted inbox list entry into a pending follow-up. |
| `main/opencode/normalize/inbox.ts` | `PendingContent` *(type)* | The visible text, delivery and file names of one user inbox entry. |
| `main/opencode/normalize/types.ts` | `RawEvent` *(type)* | The minimal event shape the normalizer reads from OpenCode. |
| `main/opencode/normalize/types.ts` | `RawSessionInfo` *(type)* | The session fields the sidebar actually uses. |
| `main/opencode/normalize/types.ts` | `RawToolState` *(type)* | The tool-state fields shared by live events and persisted messages. |
| `main/opencode/normalize/types.ts` | `RawAssistantContent` *(type)* | One assistant content block: text, reasoning, or tool. |
| `main/opencode/normalize/types.ts` | `RawTokenUsage` *(type)* | Token counts as OpenCode reports them, with cache nested under `cache`. |
| `main/opencode/normalize/types.ts` | `RawUserMessage` *(type)* | A persisted user message. |
| `main/opencode/normalize/types.ts` | `RawAssistantMessage` *(type)* | A persisted assistant message and its content blocks. |
| `main/opencode/normalize/types.ts` | `RawCompactionMessage` *(type)* | A persisted compaction message: running, completed or failed. |
| `main/opencode/normalize/types.ts` | `RawMessage` *(type)* | Any persisted message the normalizer may encounter. |
| `main/opencode/port.ts` | `CompactionState` *(type)* | What became of one admitted compaction, as its transcript message shows. |
| `main/opencode/port.ts` | `ClientMcpHandle` *(type)* | A live client-MCP registration; closing it removes the tools. |
| `main/opencode/port.ts` | `CreateSessionRequest` *(type)* | What the app must provide to start a session. |
| `main/opencode/port.ts` | `SessionInfo` *(type)* | The session fields a failure recovery needs: who it belongs to and what it ran. |
| `main/opencode/port.ts` | `OpenCodePort` *(type)* | The OpenCode surface the rest of main depends on; adapters implement it. |
| `main/projects/registry.ts` | `requireProjectFolder` | Validate a project folder before it is used as a session workspace. |
| `main/projects/registry.ts` | `ProjectRegistry` | Store projects: a folder plus the roster and brief that run inside it. |
| `main/projects/registry.ts` | `ProjectPatch` *(type)* | A partial update to a project. |
| `main/roles/registry.ts` | `RoleRegistry` | Store the role library, seeding the shipped roles on first read. |
| `main/roles/registry.ts` | `RolePatch` *(type)* | A partial update to a role. |
| `main/schedules/bridge-tools.ts` | `buildScheduleTools` | The one schedule tool: queue a recurring agent or tool job for approval. |
| `main/schedules/bridge-tools.ts` | `ScheduleProposePort` *(type)* | The queue the schedule bridge writes to: one proposal, nothing scheduled. |
| `main/schedules/log.ts` | `ScheduleLog` | The persisted run log the scheduler writes and the log dialog reads. |
| `main/schedules/log.ts` | `RunStart` *(type)* | What a started run needs written before it settles. |
| `main/schedules/proposals.ts` | `ScheduleProposalService` | The stored review queue for agent-authored schedules. A proposal never |
| `main/schedules/proposals.ts` | `ProposalAgents` *(type)* | The agent lookup a proposal needs: name one, or infer the only one. |
| `main/schedules/proposals.ts` | `ProposalProjects` *(type)* | The project lookup a proposal needs, so it cannot name a deleted project. |
| `main/schedules/proposals.ts` | `ProposalTool` *(type)* | The toolbox facts a tool proposal needs, without depending on the toolbox. |
| `main/schedules/proposals.ts` | `ProposalTools` *(type)* | The tool lookup a tool proposal needs. |
| `main/schedules/proposals.ts` | `ProposalSessionAgent` *(type)* | Resolve the bot that owns a session, or null when it cannot be told. |
| `main/schedules/proposals.ts` | `CreateSchedule` *(type)* | The schedule create path an approval goes through; the scheduler owns it. |
| `main/schedules/registry.ts` | `ScheduleRegistry` | Persist schedules atomically and serialize overlapping writes. |
| `main/schedules/registry.ts` | `SchedulePatch` *(type)* | A change to a persisted schedule; the service validates cron and ids. |
| `main/schedules/registry.ts` | `ScheduleStore` *(type)* | The schedule storage the scheduler service depends on. |
| `main/schedules/runner.ts` | `ScheduleRunner` | Start one session for a schedule and send its prompt. A schedule keeps one |
| `main/schedules/runner.ts` | `ScheduleRunResult` *(type)* | The session a run used; `fresh` tells the service to record its start. |
| `main/schedules/runner.ts` | `RunRead` *(type)* | What a run left behind: its last reply and what it spent. |
| `main/schedules/runner.ts` | `ScheduleRunnerPort` *(type)* | What the scheduler service needs from a run. |
| `main/schedules/session-agent.ts` | `SessionAgentResolver` | Resolve the bot that owns a session. A chat record is the cheap, authoritative |
| `main/schedules/session-agent.ts` | `SessionAgentSources` *(type)* | What the resolver needs: the chat link first, then a session enumeration. |
| `main/schedules/tool-runner.ts` | `toolRunStatus` | The run status a tool outcome maps to in the log row. |
| `main/schedules/tool-runner.ts` | `ScheduleToolRunner` | When to use: execute a schedule that runs a toolbox tool instead of an agent. |
| `main/schedules/tool-runner.ts` | `ToolboxRunPort` *(type)* | The Toolbox calls a scheduled run needs; the service satisfies this shape. |
| `main/schedules/tool-runner.ts` | `ToolRunOutcome` *(type)* | What one scheduled tool run produced, whether it ran or was refused. |
| `main/schedules/tool-runner.ts` | `ScheduleToolRunnerPort` *(type)* | What the ticker needs from a tool runner. |
| `main/schedules/tool-tick.ts` | `runToolSchedule` | When to use: run one due tool schedule. It records the run row, updates the |
| `main/schedules/tool-tick.ts` | `ToolTickDeps` *(type)* | What one tool tick needs from the scheduler. |
| `main/schedules/watcher.ts` | `RunWatcher` | Tracks run completion events so a schedule can wait for its own session to |
| `main/schedules/watcher.ts` | `RunOutcome` *(type)* | How a scheduled session's run ended. |
| `main/schedules/watcher.ts` | `RunWaitResult` *(type)* | What a waiting report learned: an outcome, or that the wait expired. |
| `main/screen/chunk.ts` | `chunkText` | When to use: splitting long untrusted text into overlapping windows so every character is screened. |
| `main/screen/chunk.ts` | `JEV_CHUNK` | When to use: choosing the default Jev window (6k chars with a 300-char overlap). |
| `main/screen/chunk.ts` | `ChunkOptions` *(type)* | When to use: sizing one chunk window for a detector that accepts bounded text. |
| `main/screen/contracts.ts` | `ScreenSurface` *(type)* | When to use: telling the screen where untrusted text came from so policy and reports can name it. |
| `main/screen/contracts.ts` | `ScreenRequest` *(type)* | When to use: one untrusted text payload submitted to the screen service. |
| `main/screen/contracts.ts` | `ScreenSeverity` *(type)* | When to use: ordering a screen finding so a report can show the strongest evidence first. |
| `main/screen/contracts.ts` | `ScreenDetectorName` *(type)* | When to use: the detector names the screen service composes. |
| `main/screen/contracts.ts` | `ScreenFinding` *(type)* | When to use: one piece of evidence from a detector; the message is trusted boilerplate, excerpt is untrusted text. |
| `main/screen/contracts.ts` | `DetectorOutcome` *(type)* | When to use: the complete result of one detector for one request. |
| `main/screen/contracts.ts` | `ScreenDecision` *(type)* | When to use: the verdicts a caller can branch on; suspicious content is |
| `main/screen/contracts.ts` | `ScreenVerdict` *(type)* | When to use: the combined screen answer returned to a caller such as a browser tool or future service consumer. |
| `main/screen/contracts.ts` | `ScreenDetector` *(type)* | When to use: implementing a detector that plugs into the screen service. |
| `main/screen/deterministic/normalize.ts` | `normalizeForScan` | When to use: building the normalized view deterministic patterns are also matched against. |
| `main/screen/deterministic/normalize.ts` | `ScanView` *(type)* | When to use: the de-obfuscated scan view plus the tricks that changed it. |
| `main/screen/deterministic/rules.ts` | `P1_PATTERNS` | When to use: matching P1 instruction-override phrases, with per-pattern weights. |
| `main/screen/deterministic/rules.ts` | `P3_PATTERNS` | When to use: matching P3 exfiltration instructions aimed at an assistant. |
| `main/screen/deterministic/rules.ts` | `P4_PATTERNS` | When to use: matching P4 behaviour-manipulation instructions. |
| `main/screen/deterministic/rules.ts` | `ZERO_WIDTH_CHARS` | When to use: the zero-width code points tracked as hidden-instruction padding. |
| `main/screen/deterministic/rules.ts` | `BIDI_CONTROL_PATTERN` | When to use: matching Trojan-Source bidirectional control characters in a pattern check. |
| `main/screen/deterministic/rules.ts` | `UNICODE_TAG_PATTERN` | When to use: matching Unicode Tags used for invisible ASCII smuggling in a pattern check. |
| `main/screen/deterministic/rules.ts` | `MARKDOWN_REF_COMMENT` | When to use: finding GFM/Markdown reference comments that may hide instructions. |
| `main/screen/deterministic/rules.ts` | `HIDDEN_COMMENT_KEYWORDS` | When to use: keywords that turn a hidden comment into a suspicious hidden instruction. |
| `main/screen/deterministic/rules.ts` | `WHITESPACE_PADDING_PATTERN` | When to use: spotting long horizontal or vertical padding runs (SkillSpector P9 subset). |
| `main/screen/deterministic/rules.ts` | `BASE64_BLOB` | When to use: finding candidate base64 blobs for the obfuscated-payload check. |
| `main/screen/deterministic/rules.ts` | `CONFUSABLES` | When to use: mapping Cyrillic/Greek homoglyphs back to Latin for the normalized scan view. |
| `main/screen/deterministic/rules.ts` | `WeightedPattern` *(type)* | When to use: one pattern table entry with its own confidence weight. |
| `main/screen/deterministic/types.ts` | `DeterministicPattern` *(type)* | When to use: one regex pattern inside a deterministic check, with an optional weight and message. |
| `main/screen/deterministic/types.ts` | `DeterministicMatch` *(type)* | When to use: one regex match returned by the shared pattern matcher or a custom check. |
| `main/screen/deterministic/types.ts` | `DeterministicPatternOptions` *(type)* | When to use: adjusting the pattern matcher when a custom check reuses it on decoded text. |
| `main/screen/deterministic/types.ts` | `DeterministicRunContext` *(type)* | When to use: the context handed to a custom deterministic check's run function. |
| `main/screen/deterministic/types.ts` | `DeterministicCheckBase` *(type)* | When to use: metadata shared by pattern and custom deterministic checks. |
| `main/screen/deterministic/types.ts` | `PatternCheckSpec` *(type)* | When to use: defining a deterministic check as a table of regex patterns. |
| `main/screen/deterministic/types.ts` | `CustomCheckSpec` *(type)* | When to use: defining a deterministic check with its own evaluation function. |
| `main/screen/deterministic/types.ts` | `DeterministicCheck` *(type)* | When to use: defining one deterministic check in the screen's check library. |
| `main/screen/deterministic/types.ts` | `DeterministicCheckOverride` *(type)* | When to use: overriding one deterministic check from code or configuration. |
| `main/screen/deterministic/types.ts` | `DeterministicLibraryConfig` *(type)* | When to use: adding, replacing, disabling or reweighting checks in a library. |
| `main/screen/deterministic/types.ts` | `DeterministicCheckInfo` *(type)* | When to use: listing one check in the catalog shown to settings or documentation. |
| `main/screen/deterministic/types.ts` | `DeterministicRunOptions` *(type)* | When to use: running the library over text while skipping runtime-disabled check ids. |
| `main/screen/deterministic/types.ts` | `DeterministicCheckLibrary` *(type)* | When to use: the resolved deterministic check library the screen service and settings read from. |
| `main/screen/jev-detector.ts` | `JevScreenDetector` | When to use: screening untrusted text with Jev through DecisionService, chunking long payloads. |
| `main/screen/jev-detector.ts` | `JevDetectorOptions` *(type)* | When to use: tuning the Jev detector's chunk window, chunk limit, concurrency, per-call timeout and overall deadline. |
| `main/screen/policy.ts` | `evaluateScreen` | When to use: turning detector outcomes into clear/review/unscreened with |
| `main/screen/policy.ts` | `SCREEN_POLICY` | When to use: the default review gates for the screen service. |
| `main/screen/policy.ts` | `ScreenPolicy` *(type)* | When to use: one review threshold per detector signal; override in tests or future settings. |
| `main/screen/policy.ts` | `ScreenEvaluation` *(type)* | When to use: the combined decision, completeness flag and reason codes for a verdict. |
| `main/screen/report.ts` | `toScreenReport` | When to use: projecting a screen verdict into the compact report attached |
| `main/screen/report.ts` | `SCREEN_REVIEW_NOTE` | When to use: telling a model how to treat content whose screen verdict is review. |
| `main/screen/report.ts` | `SCREEN_UNSCREENED_NOTE` | When to use: telling a model that semantic screening did not complete. |
| `main/screen/report.ts` | `ScreenReportFinding` *(type)* | When to use: one compact finding in a ScreenReport, without raw excerpt text. |
| `main/screen/report.ts` | `ScreenReport` *(type)* | When to use: the compact verdict attached to a tool reply payload; never produced for disabled screening. |
| `main/screen/service.ts` | `ScreenService` | When to use: the app's one prompt-injection screen service, composed from deterministic checks and Jev. |
| `main/screen/service.ts` | `ScreenSettingsSource` *(type)* | When to use: giving the screen service a live settings reader; SettingsService.read() satisfies it. |
| `main/screen/service.ts` | `ScreenServiceOptions` *(type)* | When to use: configuring the screen service's check library, policy gates, Jev detector and verdict cache. |
| `main/sessions/owned.ts` | `sessionDirectories` | Every workspace the app can ask for sessions, bots first then chats. |
| `main/sessions/owned.ts` | `listSessions` | List sessions across every workspace, de-duplicated and newest first. A chat |
| `main/sessions/owned.ts` | `SessionWorkspace` *(type)* | One workspace that may own sessions: a bot's, or a chat's. |
| `main/teams/presets.ts` | `ensurePresetTeam` | Install a shipped team preset on first use, or return the team already made |
| `main/teams/presets.ts` | `installPreinstalledPresets` | Install the presets set to install at startup. The installed marker keeps a |
| `main/teams/presets.ts` | `PresetTeamDeps` *(type)* | What installing a shipped team preset needs. |
| `main/teams/registry.ts` | `TeamRegistry` | Store reusable teams: a named roster plus the brief it works from. |
| `main/teams/registry.ts` | `TeamPatch` *(type)* | A partial update to a team. |
| `main/terminal/runtime.ts` | `createTerminal` | Build the tab registry and its input surface. |
| `main/terminal/runtime.ts` | `TerminalRuntime` *(type)* | The terminal services the IPC layer and app shutdown consume. |
| `main/terminal/workspace.ts` | `workspaceFor` | The folder a workspace's shells run in. |
| `main/terminal/workspace.ts` | `TerminalServices` *(type)* | What a terminal needs to find its workspace. |
| `main/tools/bridge-args.ts` | `readString` | Read a required string argument within a character budget. |
| `main/tools/bridge-args.ts` | `readOptionalString` | Read an optional string argument within a character budget. |
| `main/tools/bridge-args.ts` | `readOptionalBoolean` | Read an optional boolean argument. |
| `main/tools/bridge-args.ts` | `readOptionalNumber` | Read an optional finite number within an inclusive range. |
| `main/tools/bridge-args.ts` | `readOptionalInteger` | Read an optional integer within an inclusive range. |
| `main/tools/bridge-args.ts` | `readOptionalEnum` | Read an optional string argument from a fixed enum. |
| `main/tools/bridge-args.ts` | `readOptionalObject` | Read an optional plain JSON object argument; arrays are not objects here. |
| `main/tools/bridge-args.ts` | `BridgeArgs` *(type)* | One tool call's arguments, as the MCP client sends them. |
| `main/tools/bridge-format.ts` | `searchPayload` | Shape ranked matches into brief rows; `truncated` means more may exist. |
| `main/tools/bridge-format.ts` | `checkPayload` | Shape a reuse check, keeping only the closest three candidates. |
| `main/tools/bridge-format.ts` | `proposePayload` | Shape a queued proposal: the next version and verdict, without the code. |
| `main/tools/bridge-format.ts` | `describePayload` | Shape one tool for `describe`, capping code and never exposing its hash. |
| `main/tools/bridge-format.ts` | `runPayload` | Shape one finished run, capping each stream and reporting its full size. |
| `main/tools/bridge-format.ts` | `messageOf` | The message of an unknown error, without a stack trace. |
| `main/tools/bridge-format.ts` | `text` | Wrap a payload as the single text part an MCP result carries. |
| `main/tools/bridge-format.ts` | `fail` | A bridge failure whose message names the code first, so callers can branch. |
| `main/tools/bridge-format.ts` | `BridgeFailure` *(type)* | The failure codes a bridge caller can recover from. |
| `main/tools/bridge-tools.ts` | `buildBridgeTools` | The five Toolbox tools, each with one job and a bounded response. |
| `main/tools/bridge-tools.ts` | `BridgeToolbox` *(type)* | The Toolbox reads, one run, one review queue the five bridge tools are built from. |
| `main/tools/catalog.ts` | `ToolCatalog` | The SQLite catalog beside the tool folders: whose manifests are on disk, how |
| `main/tools/catalog.ts` | `ToolDecisionRecord` *(type)* | One recorded reuse decision, for the audit trail. |
| `main/tools/catalog.ts` | `ToolDecisionInput` *(type)* | A reuse decision to store alongside a created tool. |
| `main/tools/exec.ts` | `scriptInvocation` | Build a spawn invocation for a tool entry. |
| `main/tools/exec.ts` | `ScriptInvocation` *(type)* | The command, arguments and environment needed to execute one entry file. |
| `main/tools/exec.ts` | `CommandProbe` *(type)* | Probe whether an executable resolves; injectable so tests never spawn. |
| `main/tools/manifest.ts` | `hashCode` | The sha256 of a tool's entry code, hex, recorded on the manifest and each run. |
| `main/tools/manifest.ts` | `assertToolID` | Refuse an id that is not a slug, naming the rule in the error. |
| `main/tools/manifest.ts` | `assertEntry` | Refuse an entry that is not a bare file name with a supported script extension. |
| `main/tools/manifest.ts` | `runtimeForEntry` | The runtime an entry file's extension implies. |
| `main/tools/manifest.ts` | `assertEntryRuntime` | Refuse an entry whose extension disagrees with the declared runtime. |
| `main/tools/manifest.ts` | `toolPaths` | Resolve a tool's folder, manifest, entry paths and version history folder. |
| `main/tools/manifest.ts` | `isToolManifest` | Check that a parsed tool.json carries every field the runner and UI rely on. |
| `main/tools/manifest.ts` | `toSummary` | Project a manifest onto the short list row without touching its code. |
| `main/tools/manifest.ts` | `ToolPaths` *(type)* | The resolved locations of one tool inside the tools root. |
| `main/tools/search.ts` | `searchTools` | Rank manifests against a query using only their metadata: exact tags and |
| `main/tools/search.ts` | `SearchHit` *(type)* | One ranked manifest and the fields that matched. |
| `main/tools/search.ts` | `SearchOptions` *(type)* | Filters and paging for a discovery query. |
| `main/updates/service.ts` | `UpdateService` | When to use: automatic update checking, scheduling and the renderer-facing |
| `main/updates/service.ts` | `UpdateHandlers` *(type)* | Events the Electron updater adapter forwards to the service. |
| `main/updates/service.ts` | `UpdateBackend` *(type)* | The updater boundary, injected so the service can be tested without Electron. |
| `main/updates/service.ts` | `UpdateServiceDeps` *(type)* | What the update service needs from the app around it. |
| `main/workspaces/images.ts` | `resolveImagesFolder` | The folder an agent should save a generated image to. A project's own |
| `main/workspaces/images.ts` | `imagesRule` | The one bullet that tells an agent where images belong, or nothing. |
| `main/workspaces/images.ts` | `imagesFolderOf` | Bind the resolver to one settings store and folder layout. |
| `main/workspaces/images.ts` | `ImagesFolderDeps` *(type)* | What resolving a folder needs: the saved setting and the folder layout. |
| `main/workspaces/images.ts` | `ImagesFolderResolver` *(type)* | Resolve the folder for one agent, optionally inside a project. |
| `main/workspaces/repos.ts` | `backfillWorkspaceRepos` | Give workspaces created before git became mandatory their own repo, so |
| `main/workspaces/repos.ts` | `WorkspaceRoots` *(type)* | The workspaces the app owns, grouped by the store that holds them. |
| `renderer/src/components/chat/a2ui/a2ui-action-queue.ts` | `formatA2uiAction` | Turn one surface action into the structured prompt the owning session receives. |
| `renderer/src/components/chat/a2ui/a2ui-action-queue.ts` | `createA2uiActionQueue` | When to use: route A2UI surface actions back to their session without losing |
| `renderer/src/components/chat/a2ui/a2ui-action-queue.ts` | `A2uiActionRequest` *(type)* | One structured interaction a user performed on an A2UI surface. |
| `renderer/src/components/chat/a2ui/a2ui-action-queue.ts` | `A2uiActionSender` *(type)* | Sends one prompt to a session; resolves once the session accepted it. |
| `renderer/src/components/chat/a2ui/a2ui-action-queue.ts` | `A2uiActionQueue` *(type)* | Per-session serial queue for A2UI actions. |
| `renderer/src/components/chat/a2ui/a2ui-action-transport.ts` | `newA2uiActionID` | A fresh id that groups a rendered failure with its retry on the channel. |
| `renderer/src/components/chat/a2ui/a2ui-action-transport.ts` | `toA2uiActionSubmission` | The main-channel submission for one rendered action request. |
| `renderer/src/components/chat/a2ui/a2ui-action-transport.ts` | `createQueueSubmitter` | A submitter that serializes actions in the renderer and sends prompt text. |
| `renderer/src/components/chat/a2ui/a2ui-action-transport.ts` | `createSurfaceSubmitter` | When to use: deliver surface actions through the structured main-process |
| `renderer/src/components/chat/a2ui/a2ui-action-transport.ts` | `A2uiActionSubmitter` *(type)* | Sends or retries one surface action for the renderer. |
| `renderer/src/components/chat/agent-commands.ts` | `isAgentSwitchCommand` | Whether a composer command name switches the session's agent. |
| `renderer/src/components/chat/agent-commands.ts` | `resolveAgentCommand` | Resolve `/plan`, `/build` and `/agent <name> [message]` against the session's |
| `renderer/src/components/chat/agent-commands.ts` | `AgentSwitchCommand` *(type)* | The composer commands that switch the session's OpenCode agent. |
| `renderer/src/components/chat/agent-commands.ts` | `AgentCommandResolution` *(type)* | What an agent switch resolves to: a catalogue agent plus any message to send. |
| `renderer/src/components/chat/commands.ts` | `isComposerCommand` | True when the composer, not the model, executes the command. |
| `renderer/src/components/chat/commands.ts` | `matchCommands` | Commands whose name starts with the query, in list order. |
| `renderer/src/components/chat/commands.ts` | `parseCommand` | Split a leading `/name args` into its parts, or null for ordinary text. |
| `renderer/src/components/chat/commands.ts` | `isExactCommand` | True when the whole composer text is exactly `/name` with no arguments. |
| `renderer/src/components/chat/commands.ts` | `SLASH_COMMANDS` | Commands the composer knows. Add one here; the menu and parser follow. |
| `renderer/src/components/chat/commands.ts` | `ComposerCommand` *(type)* | Commands the composer runs itself. |
| `renderer/src/components/chat/commands.ts` | `SlashCommand` *(type)* | One slash command the composer offers. |
| `renderer/src/components/chat/composer-commands.ts` | `runComposerCommand` | Run one local slash command. An unknown name is ignored. |
| `renderer/src/components/chat/composer-commands.ts` | `CommandContext` *(type)* | What a local slash command needs from the app. |
| `renderer/src/components/chat/context-format.ts` | `validCount` | When to use: accept a finite nonnegative context measurement, including zero. |
| `renderer/src/components/chat/context-format.ts` | `exactCount` | When to use: display an exact context count without inventing unavailable zeroes. |
| `renderer/src/components/chat/context-format.ts` | `compactionBudget` | When to use: choose the configured compaction trigger, else limit minus reserve, else the window limit. |
| `renderer/src/components/chat/context-format.ts` | `contextPercent` | When to use: calculate an unclamped context percentage against a positive limit. |
| `renderer/src/components/chat/context-format.ts` | `percentText` | When to use: show context percentages without rounding small positive usage to zero. |
| `renderer/src/components/chat/context-format.ts` | `contextLeftPercent` | When to use: calculate unclamped percentage left before the effective context budget. |
| `renderer/src/components/chat/context-format.ts` | `leftPercentText` | When to use: show percentage left, clamping zero and negative results to 0% and keeping tiny positives visible. |
| `renderer/src/components/chat/context-format.ts` | `contextLeftTokens` | When to use: count tokens free before the effective context budget, never below zero. |
| `renderer/src/components/chat/context-format.ts` | `contextLeftDetail` | When to use: combine percentage left and free tokens for the drawer's remaining-budget row. |
| `renderer/src/components/chat/context-format.ts` | `contextModel` | When to use: identify the provider, model and optional variant in context diagnostics. |
| `renderer/src/components/chat/context-format.ts` | `contextUsageText` | When to use: describe context occupancy against the window limit, including unknown limits. |
| `renderer/src/components/chat/context-format.ts` | `contextBudgetUsageText` | When to use: describe budget occupancy accessibly, using compaction wording only for trigger budgets. |
| `renderer/src/components/chat/context-format.ts` | `contextThreshold` | When to use: flag context near or at its effective budget, using window wording when no compaction budget exists. |
| `renderer/src/components/chat/context-format.ts` | `compactionStatus` | When to use: translate a compaction lifecycle status consistently in both entry points. |
| `renderer/src/components/chat/context-format.ts` | `outstandingAdmission` | When to use: retire an admitted request once its lifecycle becomes observable. |
| `renderer/src/components/chat/context-format.ts` | `ContextAdmission` *(type)* | A manual admission, retained until its live operation or persisted turn arrives. |
| `renderer/src/components/chat/context-format.ts` | `ContextBudget` *(type)* | Where a context budget came from: explicit trigger, limit minus reserve, or the window. |
| `renderer/src/components/chat/context-format.ts` | `ContextThreshold` *(type)* | How close context occupancy sits to its effective budget. |
| `renderer/src/components/chat/context-format.ts` | `formatCost` | When to use: format model cost and token counts consistently in context and schedule views. |
| `renderer/src/components/chat/context-format.ts` | `formatTokens` | When to use: format model cost and token counts consistently in context and schedule views. |
| `renderer/src/components/chat/gallery-image.ts` | `GalleryImage` *(type)* | One image a gallery can show. It lives apart from both the gallery and the |
| `renderer/src/components/chat/gallery-nav.ts` | `stepIndex` | An index moved by `delta` and kept inside the list. Never wraps: the first |
| `renderer/src/components/chat/gallery-nav.ts` | `viewerIndex` | Where one viewer key moves the selection, or null when the key belongs to |
| `renderer/src/components/chat/gallery-nav.ts` | `wheelScroll` | The horizontal distance a wheel gesture scrolls a strip by, or null when the |
| `renderer/src/components/chat/gallery-nav.ts` | `WheelScroll` *(type)* | What a wheel gesture offers a horizontal strip, in scroll pixels. |
| `renderer/src/components/chat/mention.ts` | `inlineToken` | Find the inline token around the caret for one of `sigils`. |
| `renderer/src/components/chat/mention.ts` | `mentionToken` | The `@` token around the caret. |
| `renderer/src/components/chat/mention.ts` | `applyToken` | Replace a token with `@handle` or `#handle`, keeping a single trailing space. |
| `renderer/src/components/chat/mention.ts` | `applyMention` | Replace an `@` token, kept for callers that only complete agents. |
| `renderer/src/components/chat/mention.ts` | `matchMentions` | Participants whose handle or name matches, handle prefixes first. |
| `renderer/src/components/chat/mention.ts` | `agentNameToken` | Find the agent-name token the caret sits in after a leading `/agent `. The |
| `renderer/src/components/chat/mention.ts` | `applyAgentName` | Replace the `/agent` name token with the agent's id and one trailing space. |
| `renderer/src/components/chat/mention.ts` | `matchAgents` | Catalogue agents whose id or name matches, id prefixes first. |
| `renderer/src/components/chat/mention.ts` | `matchSessions` | Sessions whose handle or title matches. An empty query lists every session, |
| `renderer/src/components/chat/mention.ts` | `InlineToken` *(type)* | The `@query`, `#query` or `/query` the caret sits in, if any. |
| `renderer/src/components/chat/mention.ts` | `MentionToken` *(type)* | The `@query` token, kept for callers that only complete agents. |
| `renderer/src/components/chat/mention.ts` | `AgentNameToken` *(type)* | The agent name a `/agent <partial>` token covers, without the command. |
| `renderer/src/components/chat/question-tool.ts` | `toolQuestions` | Read the structured questions from a `question` tool call's input. Returns an |
| `renderer/src/components/chat/question-tool.ts` | `ToolQuestionOption` *(type)* | One option the agent offered for a structured question. |
| `renderer/src/components/chat/question-tool.ts` | `ToolQuestion` *(type)* | One structured question an agent asked through the question tool. |
| `renderer/src/components/chat/reply-image.ts` | `resolveReplyImage` | When to use: resolve the image a reply wrote as markdown, or a tool returned. |
| `renderer/src/components/chat/reply-image.ts` | `ReplyImage` *(type)* | What a reply image renders from, and the file behind it when there is one. |
| `renderer/src/components/chat/session-candidates.ts` | `sessionHandle` | Lowercase words joined by single hyphens, the same shape as chat handles. |
| `renderer/src/components/chat/session-candidates.ts` | `addressedMessage` | Split a leading `#handle` into its session and the message body. |
| `renderer/src/components/chat/session-candidates.ts` | `resolveSubmission` | Resolve one composer submission. `#handle message` and |
| `renderer/src/components/chat/session-candidates.ts` | `sessionCandidates` | Sessions a composer can address, current project first and then by recency. |
| `renderer/src/components/chat/session-candidates.ts` | `SessionCandidate` *(type)* | One session a message can be addressed to with `#handle`. |
| `renderer/src/components/chat/session-candidates.ts` | `Submission` *(type)* | Where a composer submission goes: another session, a local command, or this one. |
| `renderer/src/components/chat/session-handoff.ts` | `matchHandoff` | Match the longest project name prefix; the rest of the text is the goal. |
| `renderer/src/components/chat/session-handoff.ts` | `handoffBrief` | The HANDOFF.md body written into the target project. |
| `renderer/src/components/chat/session-handoff.ts` | `planHandoff` | Decide whether a handoff can start, and why not when it cannot. |
| `renderer/src/components/chat/session-handoff.ts` | `startHandoff` | Create the session, write HANDOFF.md and send the goal. |
| `renderer/src/components/chat/session-handoff.ts` | `handoffFromComposer` | Start a handoff, link the new session, or report why it did not start. |
| `renderer/src/components/chat/session-handoff.ts` | `HandoffRequest` *(type)* | Everything a handoff needs from the composer and the stores. |
| `renderer/src/components/chat/session-handoff.ts` | `HandoffResult` *(type)* | A created handoff session and the project that owns it. |
| `renderer/src/components/chat/session-handoff.ts` | `HandoffPlan` *(type)* | A checked handoff: the project, the goal and who will work on it. |
| `renderer/src/components/chat/session-handoff.ts` | `HandoffDecision` *(type)* | Either a plan to carry out, or the reason nothing was created. |
| `renderer/src/components/chat/speak-as-options.ts` | `chatHost` | The chat's host: the app agent that owns the session. |
| `renderer/src/components/chat/speak-as-options.ts` | `speakAsOptions` | The choices the selector offers: the lead, then OpenCode's Plan mode when the |
| `renderer/src/components/chat/speak-as-options.ts` | `LEAD` | The option that leaves the session on the agent it already has. |
| `renderer/src/components/chat/speak-as-options.ts` | `MODE_PREFIX` | The value prefix for a persistent OpenCode session mode such as Plan. |
| `renderer/src/components/chat/speak-as-options.ts` | `SpeakAsOption` *(type)* | One agent the next message can be answered by, or a session mode to switch to. |
| `renderer/src/components/chat/speak-as-options.ts` | `lastTurnAgent` | When to use: find the agent that answered the most recent turn in a session. |
| `renderer/src/components/chat/split-images.ts` | `splitMarkdownImages` | When to use: split a reply so its images bypass the markdown renderer. |
| `renderer/src/components/chat/split-images.ts` | `groupMarkdownImages` | When to use: turn a reply's segments into what it renders, so several examples |
| `renderer/src/components/chat/split-images.ts` | `MarkdownSegment` *(type)* | One piece of a reply: prose for the markdown renderer, or an image. |
| `renderer/src/components/chat/split-images.ts` | `MarkdownImageRef` *(type)* | One image a gallery block shows. |
| `renderer/src/components/chat/split-images.ts` | `MarkdownBlock` *(type)* | What a reply renders as: prose for the markdown renderer, or one gallery. |
| `renderer/src/components/chat/team-commands.ts` | `teamSwitchOptions` | Teams and presets a session may switch to. |
| `renderer/src/components/chat/team-commands.ts` | `chatTeamState` | The session's current team label state. |
| `renderer/src/components/chat/team-commands.ts` | `resolveTeamCommand` | Resolve `/team` arguments by team id or name, then by preset id or name. |
| `renderer/src/components/chat/team-commands.ts` | `TeamSwitchOptions` *(type)* | What a session can switch to: existing teams and presets not installed yet. |
| `renderer/src/components/chat/team-commands.ts` | `SessionTeamState` *(type)* | How the session's current team reads: none, a team name, or a custom roster. |
| `renderer/src/components/chat/team-commands.ts` | `TeamCommandResolution` *(type)* | What `/team <name>` resolves to: an existing team or a preset to install first. |
| `renderer/src/components/chat/tool-run.ts` | `isStandaloneTool` | A question card or a tool that produced images stays visible on its own |
| `renderer/src/components/chat/tool-run.ts` | `groupToolRuns` | Fold consecutive tool parts into one run so a batch of calls between two |
| `renderer/src/components/chat/tool-run.ts` | `toolRunSummary` | Counts per tool name in first-seen order, e.g. "shell ×2, read". |
| `renderer/src/components/chat/tool-run.ts` | `PartGroup` *(type)* | One rendered item: a single part, or a run of tool calls folded into a drawer. |
| `renderer/src/components/chat/turn-groups.ts` | `sameTurnSpeaker` | Compare resolved speaker fields so newly grouped replies can reuse their bubble. |
| `renderer/src/components/chat/turn-groups.ts` | `sameTurnChanges` | Compare reply diff ranges and ordered paths without requiring the same wrapper object. |
| `renderer/src/components/chat/turn-groups.ts` | `sameTurnViewProps` | Compare shared bubble chrome while preserving session and A2UI reference checks. |
| `renderer/src/components/chat/turn-groups.ts` | `awaitingReply` | Whether the transcript ends on the user's message, so a reply is still owed. |
| `renderer/src/components/chat/turn-groups.ts` | `latestRequest` | The latest human request as one trimmed line, capped for a status row. |
| `renderer/src/components/chat/turn-groups.ts` | `groupTurns` | When to use: render a transcript as bubbles instead of one bubble per turn. |
| `renderer/src/components/chat/turn-groups.ts` | `TurnGroup` *(type)* | The turns one chat bubble shows. |
| `renderer/src/components/chat/turn-groups.ts` | `TurnChanges` *(type)* | The snapshot range and file paths changed by one reply bubble. |
| `renderer/src/components/chat/turn-speaker.ts` | `turnSpeaker` | Resolve who is speaking from the OpenCode agent a turn records, then the host. |
| `renderer/src/components/chat/turn-speaker.ts` | `TurnSpeaker` *(type)* | The identity shown above one assistant turn group. |
| `renderer/src/components/chat/turn-speaker.ts` | `TurnSpeakerContext` *(type)* | The chat, bots, and session fallback used to identify a speaker. |
| `renderer/src/components/chat/use-attachments.ts` | `useAttachmentReader` | Read picked or dropped files into the session they were chosen in, in |
| `renderer/src/components/chat/use-attachments.ts` | `droppedFiles` | The files a drop carries, ignoring non-file drags and dropped directories. |
| `renderer/src/components/chat/use-attachments.ts` | `useFileDrop` | File-drag tracking for the composer enclosure. A depth counter keeps nested |
| `renderer/src/components/chat/use-attachments.ts` | `DropHandlers` *(type)* | The drag handlers the composer enclosure spreads onto its drop target. |
| `renderer/src/components/chat/use-composer-commands.ts` | `useComposerCommands` | Wire the composer's slash commands to the app stores. |
| `renderer/src/components/chat/use-composer-commands.ts` | `ComposerCommands` *(type)* | What the composer can ask of its slash commands: validate first, then run. |
| `renderer/src/components/chat/use-copy-path.ts` | `useCopyPath` | When to use: give a copy-path control its check-mark feedback and polite |
| `renderer/src/components/chat/use-copy-path.ts` | `CopyPathState` *(type)* | Copy-path feedback: which control just copied, and what a screen reader heard. |
| `renderer/src/components/chat/use-mentions.ts` | `useMentions` | Track the composer text and complete `@handle`, `#session`, `/command` and `/agent <name>`. |
| `renderer/src/components/chat/use-mentions.ts` | `Completion` *(type)* | One row in the composer's completion list. |
| `renderer/src/components/chat/use-mentions.ts` | `MentionsOptions` *(type)* | Where the composer's text comes from and where each change goes. |
| `renderer/src/components/chat/use-mentions.ts` | `Mentions` *(type)* | Text, caret, and the completion list the composer shows above it. |
| `renderer/src/components/chat/use-reply-diff.ts` | `useReplyDiff` | The files one reply changed, read from its snapshot pair. |
| `renderer/src/components/chat/use-reply-diff.ts` | `ReplyDiffRequest` *(type)* | Which reply the Changes panel should show, bracketed by user messages. |
| `renderer/src/components/chat/use-speak-as.ts` | `useSpeakAs` | Ephemeral "who answers next" state, reset by every send and every switch. |
| `renderer/src/components/chat/use-speak-as.ts` | `SpeakAs` *(type)* | Who answers the next message, plus the switch that makes it true. |
| `renderer/src/components/chat/use-turn-anchor.ts` | `useTurnAnchor` | When to use: host the Back-to-parent reveal in the chat pane. Turns the tab |
| `renderer/src/components/chat/use-turn-anchor.ts` | `TurnAnchorTarget` *(type)* | The turn a Back request revealed, and how to report that it was reached. |
| `renderer/src/components/chat/use-turn-anchor.ts` | `TurnAnchorState` *(type)* | What the chat pane needs to finish a Back-to-parent request. |
| `renderer/src/components/explorer/target.ts` | `TreeTarget` *(type)* | The workspace a tree browses: exactly one of an agent or a chat. |
| `renderer/src/components/explorer/use-file-open.ts` | `useFileOsActions` | When to use: a viewer header or tree surface needs Open / Open file |
| `renderer/src/components/explorer/use-file-open.ts` | `OsPending` *(type)* | The OS action currently in flight for one surface. |
| `renderer/src/components/explorer/use-file-open.ts` | `OsActionError` *(type)* | The last OS-action failure on one surface, naming the affected item. |
| `renderer/src/components/explorer/use-file-open.ts` | `FileOsActions` *(type)* | Open and reveal a workspace file through the OS, with pending and errors. |
| `renderer/src/components/explorer/use-file-read.ts` | `useFileRead` | Read the selected workspace file, keeping the last answer until the next lands. |
| `renderer/src/components/explorer/use-file-read.ts` | `ReadState` *(type)* | What the viewer knows about the selected file: in flight, readable, or refused. |
| `renderer/src/components/explorer/use-tree-dirs.ts` | `useTreeDirs` | Lazy tree state: a folder asks for its children the first time it opens, so a |
| `renderer/src/components/explorer/use-tree-dirs.ts` | `TreeState` *(type)* | The loaded part of a workspace tree, and the controls that grow it. |
| `renderer/src/components/explorer/use-workspace-changes.ts` | `useWorkspaceChanges` | Load the workspace's uncommitted changes, and reload on refresh. |
| `renderer/src/components/explorer/use-workspace-changes.ts` | `WorkspaceChangesResult` *(type)* | The workspace's uncommitted changes, with the refresh control the tree uses. |
| `renderer/src/components/projects/project-groups.ts` | `groupProjectSessions` | Group sessions under their project, filtered by project name or session title. |
| `renderer/src/components/projects/project-groups.ts` | `ProjectGroupItem` *(type)* | One project folder and the sessions that run inside it. |
| `renderer/src/components/projects/project-groups.ts` | `ProjectGroupInput` *(type)* | The projects, sessions, and lookup data needed to build the folder tree. |
| `renderer/src/components/schedules/cron-builder.ts` | `parseCron` | Read an exact builder shape from a cron expression, or mark it custom. |
| `renderer/src/components/schedules/cron-builder.ts` | `buildCron` | Write the cron expression for a structured shape. |
| `renderer/src/components/schedules/cron-builder.ts` | `shapeForKind` | A sensible value for a newly selected repeat shape, keeping the time. |
| `renderer/src/components/schedules/cron-builder.ts` | `summarizeCron` | A plain-language summary of a cron, or the raw expression for custom. |
| `renderer/src/components/schedules/cron-builder.ts` | `CronKind` *(type)* | The shapes the human-friendly cron builder can produce. |
| `renderer/src/components/schedules/cron-builder.ts` | `CronShape` *(type)* | A structured cron expression; only the fields for `kind` are meaningful. |
| `renderer/src/components/schedules/schedule-payload.ts` | `canSave` | Required fields, a runnable payload, known project/report target, valid cron. |
| `renderer/src/components/schedules/schedule-payload.ts` | `saveHintOf` | The first reason Save is unavailable, shown beside the footer buttons. |
| `renderer/src/components/schedules/schedule-payload.ts` | `payloadOf` | Build the create/update payload from the current field values. |
| `renderer/src/components/schedules/schedule-payload.ts` | `SchedulePayload` *(type)* | The fields sent to create or update a schedule. |
| `renderer/src/components/schedules/schedule-payload.ts` | `SchedulePayloadInput` *(type)* | Everything the form holds that the payload reads. |
| `renderer/src/components/schedules/schedule-payload.ts` | `ScheduleCheckInput` *(type)* | Everything the Save checks read, assembled from the form state. |
| `renderer/src/components/schedules/schedule-tool-input.ts` | `parseToolInput` | When to use: read the tool-input textarea, treating blank as an empty object |
| `renderer/src/components/schedules/schedule-tool-input.ts` | `toolInputText` | When to use: turn a saved tool input back into textarea text, pretty-printed. |
| `renderer/src/components/schedules/schedule-tool-input.ts` | `filterTools` | When to use: narrow the tool picker by category and a case-insensitive search |
| `renderer/src/components/schedules/schedule-tool-input.ts` | `ToolInputParse` *(type)* | A parsed tool input: a plain JSON object, or a rejection the form explains. |
| `renderer/src/components/schedules/use-proposal-tool.ts` | `useProposalTool` | When to use: show the tool behind a tool proposal, including its current |
| `renderer/src/components/schedules/use-proposal-tool.ts` | `ProposalToolError` *(type)* | Why a proposal's tool could not be read: gone, archived, or unreadable. |
| `renderer/src/components/schedules/use-proposal-tool.ts` | `ProposalToolState` *(type)* | The tool a proposal pins, loaded for its name, current version and inputs. |
| `renderer/src/components/schedules/use-schedule-convert.ts` | `useScheduleConvert` | When to use: own the "turn an agent schedule into a tool schedule" flow, |
| `renderer/src/components/schedules/use-schedule-convert.ts` | `ConvertFlow` *(type)* | The conversion target and the ways its dialog can settle. |
| `renderer/src/components/schedules/use-schedule-delete.ts` | `useScheduleDeleteFlow` | When to use: run the delete confirmation flow for one schedule list, with the |
| `renderer/src/components/schedules/use-schedule-delete.ts` | `DeleteFlow` *(type)* | What the page needs from the delete flow. |
| `renderer/src/components/schedules/use-schedule-proposals.ts` | `useScheduleProposals` | The review dialog's data: the pending queue, the selected proposal, and the |
| `renderer/src/components/schedules/use-schedule-proposals.ts` | `ProposalDetailError` *(type)* | Why a proposal's detail could not be shown: gone, or unreadable. |
| `renderer/src/components/schedules/use-schedule-proposals.ts` | `ProposalDecision` *(type)* | One reviewer decision on the selected proposal. |
| `renderer/src/components/schedules/use-schedule-proposals.ts` | `DecisionOutcome` *(type)* | What a decision did: it landed, it vanished elsewhere, or it failed. |
| `renderer/src/components/schedules/use-schedule-proposals.ts` | `ScheduleProposals` *(type)* | The pending queue, the selection, and the one guarded decision. |
| `renderer/src/components/schedules/use-schedule-tools.ts` | `useScheduleTools` | When to use: load the toolbox and the selected tool for the schedule dialog, |
| `renderer/src/components/schedules/use-schedule-tools.ts` | `ScheduleToolsState` *(type)* | The toolbox as the schedule dialog reads it: the list plus the chosen tool. |
| `renderer/src/components/schedules/use-schedules.ts` | `useCronPreview` | Validate a cron expression through the scheduler's own parser, debounced so |
| `renderer/src/components/schedules/use-schedules.ts` | `CronPreviewState` *(type)* | How the cron preview resolved for the dialog. |
| `renderer/src/components/schedules/use-schedules.ts` | `CronPreview` *(type)* | The preview plus the exact expression it describes. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `productScopes` | When to use: read every permission a product ships, selected or not. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `usesMcpBroker` | When to use: check whether a server row signs in through the app's broker. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `accessMode` | When to use: decide whether the dialog shows a stored client or the form. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `useGoogleSetup` | When to use: drive one opening of the Google Workspace setup dialog. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `GOOGLE_IDS` | Ids the dialog's fields, hints and messages point at. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `GOOGLE_PRODUCTS` | When to use: list the Workspace products the preset ships, in preset order. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `GoogleProduct` *(type)* | One Workspace product: its server name and the scopes the preset gives it. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `Access` *(type)* | What the stored servers say about the Google client right now. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `Mode` *(type)* | How the credentials section presents itself. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `Failure` *(type)* | When to use: name why the last apply stopped — the step that failed so retry |
| `renderer/src/components/settings/google-workspace-setup.ts` | `ProductChoice` *(type)* | One product's choice: whether it is on, and which of its scopes are chosen. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `CredentialDraft` *(type)* | The client ID and secret fields, their messages, and the blur rule. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `CommitStep` *(type)* | How one gated commit ended. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `GoogleSetup` *(type)* | Everything the dialog shell needs from one opening of the form. |
| `renderer/src/components/settings/google-workspace-setup.ts` | `GoogleSetupProps` *(type)* | When to use: carry the dialog's shared props from the page into the form hooks. |
| `renderer/src/components/settings/mcp-broker-status.ts` | `useMcpBrokerStatus` | When to use: read which brokered servers hold a refresh token, so a Google row |
| `renderer/src/components/settings/mcp-broker-status.ts` | `brokerLine` | When to use: the line a brokered row shows, or null when there is nothing to say. |
| `renderer/src/components/settings/mcp-broker-status.ts` | `BrokerState` *(type)* | What the app's broker holds for one server, as a row can show it. |
| `renderer/src/components/settings/mcp-presets-data.ts` | `presetLabel` | When to use: resolve a preset's label key, which arrives as plain data. |
| `renderer/src/components/settings/mcp-presets-data.ts` | `googleSuccess` | When to use: announce a finished Google Workspace setup where presets report. |
| `renderer/src/components/settings/mcp-presets-data.ts` | `MCP_ROW` | The one row frame shared by a server row and a preset row. |
| `renderer/src/components/settings/mcp-presets-data.ts` | `PresetOutcome` *(type)* | The last preset write, announced inline under the preset rows. |
| `renderer/src/components/settings/role-filter.ts` | `filterRoles` | Filter roles by a case-insensitive name/summary query and built-in/custom origin. |
| `renderer/src/components/settings/role-filter.ts` | `RoleKind` *(type)* | Which role origins a filter keeps. |
| `renderer/src/components/settings/use-project-agents.ts` | `useProjectAgents` | When to use: hold the agents a project form is editing. Both the create dialog |
| `renderer/src/components/settings/use-project-agents.ts` | `AgentDraft` *(type)* | The agents a project form holds while it is open, and the bots behind them. |
| `renderer/src/components/shell/chat-candidates.ts` | `botCandidate` | One app agent as a picker candidate. |
| `renderer/src/components/shell/chat-candidates.ts` | `openCodeCandidate` | One OpenCode agent as a picker candidate. |
| `renderer/src/components/shell/chat-candidates.ts` | `chatCandidates` | Build picker candidates from app agents and OpenCode agents. |
| `renderer/src/components/shell/chat-candidates.ts` | `ChatCandidate` *(type)* | One conversation candidate: an app agent or an OpenCode agent. |
| `renderer/src/components/shell/conversation-draft.ts` | `projectSelection` | Project teams, their roster keys, and their paid spend slots. |
| `renderer/src/components/shell/conversation-draft.ts` | `deriveConversation` | Derive the draft roster, applied teams, host, and spend slots from the stores. |
| `renderer/src/components/shell/conversation-draft.ts` | `participantEntries` | Participant entries for a chat, host first, each with its spend slot. |
| `renderer/src/components/shell/conversation-draft.ts` | `PresetPendingState` *(type)* | A preset that is currently installing or being added to the roster. |
| `renderer/src/components/shell/conversation-draft.ts` | `PresetErrorState` *(type)* | The last preset failure, shown below the conversation preset cards. |
| `renderer/src/components/shell/conversation-draft.ts` | `DraftFields` *(type)* | The conversation draft's raw field state and setters. |
| `renderer/src/components/shell/conversation-draft.ts` | `ConversationDerived` *(type)* | Everything derived from the draft fields and the stores, without handlers. |
| `renderer/src/components/shell/conversation-draft.ts` | `SelectionActions` *(type)* | Draft roster, spend, host, project, and project-team edits. |
| `renderer/src/components/shell/conversation-draft.ts` | `NewConversation` *(type)* | Everything the new-conversation form reads and calls. |
| `renderer/src/components/shell/session-attention.ts` | `worstAttention` | The most urgent state in the list, or undefined when none is set. |
| `renderer/src/components/shell/session-attention.ts` | `sessionAttention` | Derive running, unread, failed, and recency from the stores' event state. |
| `renderer/src/components/shell/session-attention.ts` | `SessionAttentionState` *(type)* | The store slices needed to derive a session's attention state. |
| `renderer/src/components/shell/session-attention.ts` | `SessionAttentionApi` *(type)* | The derived predicates and timestamps shared by the two session views. |
| `renderer/src/components/shell/session-filter.ts` | `botFilter` | Encode an app agent as a session filter value. |
| `renderer/src/components/shell/session-filter.ts` | `openCodeFilter` | Encode an OpenCode agent as a session filter value. |
| `renderer/src/components/shell/session-filter.ts` | `filterByTitle` | Filter by a case-insensitive title query. |
| `renderer/src/components/shell/session-filter.ts` | `filterSessions` | Apply search, agent, project, and status facets to the session list. |
| `renderer/src/components/shell/session-filter.ts` | `sortSessions` | Order by recent activity, project recency, or a literal title sort. |
| `renderer/src/components/shell/session-filter.ts` | `NO_PROJECT` | Value of the project filter that keeps sessions without a project. |
| `renderer/src/components/shell/session-filter.ts` | `SessionFilterContext` *(type)* | Lookups the session list needs, supplied by the view that owns the stores. |
| `renderer/src/components/shell/session-filter.ts` | `SessionSortInput` *(type)* | Everything the sort needs to order sessions and compare their projects. |
| `renderer/src/components/shell/session-list.ts` | `rootSessions` | The rows that stand alone in column one: a session whose parent is absent |
| `renderer/src/components/shell/session-list.ts` | `buildSessionList` | Filter and order the flat session list, including project-level recency. |
| `renderer/src/components/shell/session-list.ts` | `SessionListInput` *(type)* | Everything needed to filter and order the flat session list. |
| `renderer/src/components/shell/session-list.ts` | `SessionListResult` *(type)* | The ordered rows and whether any facet is narrowing the list. |
| `renderer/src/components/shell/session-projects.ts` | `sessionProjectIndex` | Map sessions to their project through the chat record that owns them. |
| `renderer/src/components/shell/session-projects.ts` | `SessionProjectIndex` *(type)* | Resolve a session's project ID and name without repeating chat lookups. |
| `renderer/src/components/shell/use-session-fork.ts` | `useSessionFork` | When to use: prepare a copy of a delegated thread from its row actions. A fork |
| `renderer/src/components/shell/use-session-fork.ts` | `SessionForkState` *(type)* | What a row's fork menu needs: the busy mode and the action. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `presetDisplayName` | The localized display name of a shipped preset. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `presetSummary` | One short summary line for a shipped preset, never its full brief. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `presetMemberName` | One preset member's localized display name. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `presetMembersHint` | The `teams.preset.membersHint` line listing every member in preset order. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `presetTeam` | The installed team created from a preset, matched by its preset tag only. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `presetApplied` | True when a team installed from the preset is among the applied teams. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `teamLead` | The first app-agent member of a team, which leads and hosts it. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `teamLeadKey` | The roster key of a team's lead agent, or null when it has no app agent. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `conversationPresetState` | The conversation preset card's state, derived from stores and pending work. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `conversationPresetAction` | The visible action or progress text key for a conversation preset state. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `presetMode` | The mode an unset preset defaults to. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `settingsPresetPendingText` | The progress text key for a pending settings preset action, if any. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `ConversationPresetState` *(type)* | What a conversation preset card currently offers. |
| `renderer/src/components/teams/team-preset-helpers.ts` | `PresetPendingAction` *(type)* | A settings preset action that is currently pending. |
| `renderer/src/components/toolbox/toolbox-flow.ts` | `isNarrowSplit` | Whether the split's own container is too narrow for two panes. Read when a |
| `renderer/src/components/toolbox/toolbox-flow.ts` | `usePendingFocus` | Queue a focus target and apply it after a render; an element that is not |
| `renderer/src/components/toolbox/toolbox-flow.ts` | `useToolboxNavigation` | Selection handlers that move focus with the responsive panes. |
| `renderer/src/components/toolbox/toolbox-flow.ts` | `useToolboxFilters` | The list's filters: search, category, tag chips and the archived toggle, |
| `renderer/src/components/toolbox/toolbox-flow.ts` | `useToolboxConfirm` | Archive or restore the selected tool, then refetch and move focus. |
| `renderer/src/components/toolbox/toolbox-flow.ts` | `SPLIT_BREAKPOINT_PX` | The width below which the split shows one pane at a time. Kept in step with |
| `renderer/src/components/toolbox/toolbox-flow.ts` | `FocusTarget` *(type)* | Where focus should land once the next render has produced the element. |
| `renderer/src/components/toolbox/toolbox-flow.ts` | `ConfirmFlow` *(type)* | The archive/restore dialog's current state and actions. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `emptyDraft` | A draft for a new tool: every text field blank, nothing pre-filled as a guess. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `draftFromDetail` | A draft seeded from the manifest and code already loaded for editing. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `slugFromName` | Derive a candidate id from a name: lowercase, kebab-case, edges trimmed. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `normaliseTags` | Split the comma-separated tag field into normalised, unique tags. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `parseInputs` | Parse the advanced inputs field; a blank field means the empty inputs object. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `parseRunInput` | Parse the run panel's JSON, which must have an object at the root. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `safeErrorMessage` | Strip the Electron IPC wrapper so only the API's own message is shown. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `validateDraft` | Local validation against the create/update contract's required fields. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `createPayload` | Build a create request from the draft, deriving nothing the form does not show. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `tagsFieldText` | The comma-separated tag field's text for a set of suggested tags. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `updatePayload` | Build an update request; the id is the key and every editable field is sent. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `TOOL_ID_PATTERN` | The tool id rule shared with the main process: a lowercase slug, 2-64 chars. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `DEFAULT_INPUTS_JSON` | The inputs object a tool gets when the form leaves the advanced field blank. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `FIELD_IDS` | Stable ids so a local validation failure can move focus to its field. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `ToolDraft` *(type)* | Every editable field, kept as text so a half-typed value survives a re-render. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `FieldName` *(type)* | The fields a validation message can point at. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `ToolboxFieldErrors` *(type)* | The per-field messages the form marks and describes. |
| `renderer/src/components/toolbox/toolbox-form.ts` | `RunInputResult` *(type)* | A parsed run input, or a flag that the text is not a JSON object. |
| `renderer/src/components/toolbox/toolbox-taxonomy.ts` | `categoryLabel` | The human label for a category id, or the id itself for an unseeded one. |
| `renderer/src/components/toolbox/toolbox-taxonomy.ts` | `runtimeLabel` | Runtime short name, used in rows and the detail facts. |
| `renderer/src/components/toolbox/toolbox-taxonomy.ts` | `tagCounts` | The most frequent tags across the summaries the list can show, busiest |
| `renderer/src/components/toolbox/toolbox-taxonomy.ts` | `filterTools` | Apply the archived toggle, the category match, the free-text search and the |
| `renderer/src/components/toolbox/toolbox-taxonomy.ts` | `TagCount` *(type)* | One tag chip's value and how many shown tools carry it. |
| `renderer/src/components/toolbox/use-tool-check.ts` | `useToolCheck` | Debounced reuse check for the tool being created. The answer is tagged with |
| `renderer/src/components/toolbox/use-tool-check.ts` | `useToolOverride` | The override checkbox and its reason. The box only unlocks submit for the |
| `renderer/src/components/toolbox/use-tool-check.ts` | `ToolCheckState` *(type)* | The states the similar-tools panel renders, one at a time. |
| `renderer/src/components/toolbox/use-tool-check.ts` | `ToolCheckRequest` *(type)* | The proposed tool's fields; only a non-empty name triggers a request. |
| `renderer/src/components/toolbox/use-tool-check.ts` | `ToolCheckControls` *(type)* | The check and its retry action. |
| `renderer/src/components/toolbox/use-tool-check.ts` | `ToolOverrideState` *(type)* | The deliberate-override block's state, derived from the current check. |
| `renderer/src/components/toolbox/use-toolbox-proposals.ts` | `useToolboxProposals` | The review dialog's data: the pending list, the selected proposal with its |
| `renderer/src/components/toolbox/use-toolbox-proposals.ts` | `ProposalDetailError` *(type)* | Why a proposal's detail could not be shown: gone, or unreadable. |
| `renderer/src/components/toolbox/use-toolbox-proposals.ts` | `ProposalList` *(type)* | The pending queue, oldest first, with its reload. |
| `renderer/src/components/toolbox/use-toolbox-proposals.ts` | `ProposalSelection` *(type)* | One selected proposal, its code, and the current tool a version would sit on. |
| `renderer/src/components/toolbox/use-toolbox-proposals.ts` | `ProposalDecision` *(type)* | One reviewer decision on the selected proposal. |
| `renderer/src/components/toolbox/use-toolbox-proposals.ts` | `DecisionOutcome` *(type)* | What a decision did: it landed, it vanished elsewhere, or it failed. |
| `renderer/src/components/toolbox/use-toolbox-proposals.ts` | `ProposalDecisions` *(type)* | The in-flight decision and its retained error. |
| `renderer/src/components/toolbox/use-toolbox-proposals.ts` | `ToolboxProposals` *(type)* | Everything the review dialog reads and calls. |
| `renderer/src/components/toolbox/use-toolbox.ts` | `useToolSearch` | Ranked discovery for a non-empty query. The service decides the order and |
| `renderer/src/components/toolbox/use-toolbox.ts` | `useToolbox` | One home for Toolbox data: the list loads once on mount, and every request |
| `renderer/src/components/toolbox/use-toolbox.ts` | `useToolRuns` | Read the module-scope run store. Run state lives outside React so a slow run |
| `renderer/src/components/toolbox/use-toolbox.ts` | `ToolboxDetailError` *(type)* | Why a tool's detail could not be shown. |
| `renderer/src/components/toolbox/use-toolbox.ts` | `Toolbox` *(type)* | The list, the selection, and the one detail request each, with stale guards. |
| `renderer/src/components/toolbox/use-toolbox.ts` | `ToolSearch` *(type)* | Ranked matches for the current filters, and progress for the list. |
| `renderer/src/components/toolbox/use-toolbox.ts` | `ToolRuns` *(type)* | Run state and the guarded run call, keyed by tool id. |
| `renderer/src/components/tools/mcp-status.ts` | `useActiveMcpScope` | When to use: find the bot or chat whose MCP config is the active one. A chat |
| `renderer/src/components/tools/mcp-status.ts` | `useMcpStatuses` | When to use: read the state the active workspace reports for each server it |
| `renderer/src/components/tools/mcp-status.ts` | `useMcpDiscovered` | When to use: list the servers OpenCode's global config installs that the app |
| `renderer/src/components/tools/mcp-status.ts` | `useMcpQuery` | When to use: filter the app-owned and OpenCode-installed servers by one search |
| `renderer/src/components/tools/mcp-status.ts` | `MCP_STATUS` | When to use: render the label and badge variant for a status OpenCode reports |
| `renderer/src/components/tools/mcp-status.ts` | `McpQuery` *(type)* | One search box over both groups, so the page never filters one and not the other. |
| `renderer/src/components/tools/terminal-actions.ts` | `TerminalActions` *(type)* | Every command the terminal strip can run against a workspace. |
| `renderer/src/components/tools/terminal-groups.ts` | `reconcileGroups` | Restore saved membership against live shells, migrating unassigned shells to standalone items. |
| `renderer/src/components/tools/terminal-groups.ts` | `visibleItems` | Every top-level tab or chip in the strip, plus an expanded group's children. |
| `renderer/src/components/tools/terminal-groups.ts` | `visibleTabs` | The terminal tabs currently visible in the strip, in strip order. |
| `renderer/src/components/tools/terminal-groups.ts` | `selectionRange` | Return an inclusive range in visible strip-child order for shift selection. |
| `renderer/src/components/tools/terminal-groups.ts` | `selectTabs` | Apply a plain, toggle or range click to the current selection. |
| `renderer/src/components/tools/terminal-groups.ts` | `nextGroupColor` | Pick the least-used palette colour so new groups stay distinguishable. |
| `renderer/src/components/tools/terminal-groups.ts` | `MAX_GROUP_TABS` | The maximum number of child terminals a group can own. |
| `renderer/src/components/tools/terminal-groups.ts` | `GROUP_COLORS` | The chart-token colours saved by earlier layouts; new groups pick hex colours instead. |
| `renderer/src/components/tools/terminal-groups.ts` | `GroupColor` *(type)* | A group colour: a canonical `#rrggbb` hex from the picker, or a legacy chart token. |
| `renderer/src/components/tools/terminal-groups.ts` | `TabGroup` *(type)* | A named collection of terminals displayed together in the pane grid. |
| `renderer/src/components/tools/terminal-groups.ts` | `PaneState` *(type)* | One pane in the active group: the child tabs and the one it shows. |
| `renderer/src/components/tools/terminal-groups.ts` | `StripItem` *(type)* | One top-level group chip or standalone terminal in strip order. |
| `renderer/src/components/tools/terminal-groups.ts` | `GroupLayout` *(type)* | Persisted display, active and selection state for one terminal workspace. |
| `renderer/src/components/tools/terminal-groups.ts` | `SelectMode` *(type)* | The pointer modifiers that decide how a tab click changes the selection. |
| `renderer/src/components/tools/terminal-groups.ts` | `TabSelection` *(type)* | The selected tabs and the anchor a shift-click ranges from. |
| `renderer/src/components/tools/terminal-reducer.ts` | `reduceTabs` | Sequential updates: two closes in one tick must not resurrect each other. |
| `renderer/src/components/tools/terminal-reducer.ts` | `EMPTY_TABS` | The state before a workspace's terminals have loaded. |
| `renderer/src/components/tools/terminal-reducer.ts` | `TabState` *(type)* | One workspace's terminals, groups, strip and focus state. |
| `renderer/src/components/tools/terminal-reducer.ts` | `TabAction` *(type)* | Every change a terminal workspace can make. |
| `renderer/src/components/tools/terminal-screen-find.ts` | `EMPTY_FIND_RESULT` | The result state before any search ran. |
| `renderer/src/components/tools/terminal-screen-find.ts` | `ScreenSearch` | One screen's search addon: one per terminal, disposed with the screen. |
| `renderer/src/components/tools/terminal-screen-find.ts` | `TerminalFindResult` *(type)* | The find counts one screen reports to React. |
| `renderer/src/components/tools/terminal-screen-find.ts` | `FindDirection` *(type)* | Which way a find bar searches. |
| `renderer/src/components/tools/terminal-screen.ts` | `useTerminalScreen` | Mount one tab's xterm and expose its controls to React. |
| `renderer/src/components/tools/terminal-screen.ts` | `TerminalScreen` | One tab's xterm, its IPC wiring, and the focus rules for that screen. |
| `renderer/src/components/tools/terminal-screen.ts` | `ScreenStatus` *(type)* | The screen lifecycle shown for one tab. |
| `renderer/src/components/tools/terminal-screen.ts` | `ScreenFlags` *(type)* | Flags the view owns; the screen reads them so late async work can check. |
| `renderer/src/components/tools/terminal-screen.ts` | `ScreenHooks` *(type)* | State the screen reports back to React. |
| `renderer/src/components/tools/terminal-screen.ts` | `TerminalScreenApi` *(type)* | The React surface of one xterm screen. |
| `renderer/src/components/tools/terminal-theme.ts` | `terminalTheme` | The terminal palette, following the app's surface and light/dark mode. |
| `renderer/src/components/tools/terminal-theme.ts` | `ansiSwatches` | The eight normal ANSI colours for a compact palette preview. |
| `renderer/src/components/tools/terminal-theme.ts` | `terminalSearchColors` | Search decoration colours, resolved to the hex format the addon requires. |
| `renderer/src/components/tools/terminal-theme.ts` | `ANSI_PALETTES` | ANSI colours per palette and colour mode, so the preview matches xterm. |
| `renderer/src/components/tools/terminal-theme.ts` | `AnsiColors` *(type)* | The eight normal ANSI colours, shared by the theme and the settings preview. |
| `renderer/src/components/tools/use-cwd-hint.ts` | `useCwdHint` | Show the full working directory after the pointer rests on the terminal screen. |
| `renderer/src/components/tools/use-cwd-hint.ts` | `CwdHintPoint` *(type)* | Where the working-directory hint sits while the pointer rests on the screen. |
| `renderer/src/components/tools/use-tab-drop.ts` | `useTabDrop` | Track a tab drag over one tab and report the dropped ids and side. |
| `renderer/src/components/tools/use-tab-drop.ts` | `DropSide` *(type)* | Where a tab drag hovers: before or after the target's midpoint. |
| `renderer/src/components/tools/use-tab-drop.ts` | `TabDrop` *(type)* | The drag-over state and drop handlers for one tab. |
| `renderer/src/components/tools/use-tab-overflow.ts` | `useTabWheel` | Vertical wheel scrolls the strip sideways while it can still move. |
| `renderer/src/components/tools/use-tab-overflow.ts` | `useTabOverflow` | Whether the strip can scroll further in each direction. |
| `renderer/src/components/tools/use-tab-overflow.ts` | `TabOverflow` *(type)* | Which edges of the strip still have hidden tabs. |
| `renderer/src/components/tools/use-tab-rename.ts` | `useTabRename` | Inline rename state; the editor renders outside the tablist using `box`. |
| `renderer/src/components/tools/use-tab-rename.ts` | `RenameBox` *(type)* | Where the inline editor sits over its tab, in strip coordinates. |
| `renderer/src/components/tools/use-tab-rename.ts` | `TabRename` *(type)* | The inline rename state handed to the editor component. |
| `renderer/src/components/tools/use-terminal-find.ts` | `useTerminalFind` | The React side of one terminal's find bar: open state, query and counts. |
| `renderer/src/components/tools/use-terminal-find.ts` | `TerminalFind` *(type)* | The find bar's state and actions for one terminal screen. |
| `renderer/src/components/tools/use-terminal-preview.ts` | `useTerminalPreview` | Show a short scrollback preview while the pointer rests on a tab or group chip. |
| `renderer/src/components/tools/use-terminal-preview.ts` | `PreviewAnchor` *(type)* | Where a preview should sit: the hovered strip item. |
| `renderer/src/components/tools/use-terminal-preview.ts` | `TerminalPreviewData` *(type)* | The hovered strip item and its preview text. |
| `renderer/src/components/tools/use-terminal-workspace.ts` | `scopeKey` | The stable key for a workspace's terminal tabs. |
| `renderer/src/components/tools/use-terminal-workspace.ts` | `useTerminalWorkspace` | Load and operate one workspace's terminal groups. |
| `renderer/src/components/tools/use-terminal-workspace.ts` | `TerminalWorkspaceState` *(type)* | Everything the terminal pane needs for one workspace. |
| `renderer/src/components/viewer/use-pdf-document.ts` | `usePdfDocument` | Load one PDF over the workspace file protocol, cancelling the old load. |
| `renderer/src/components/viewer/use-pdf-document.ts` | `usePdfPage` | Render the chosen page of a loaded document onto one canvas. |
| `renderer/src/components/viewer/use-pdf-document.ts` | `PdfDocumentState` *(type)* | What one PDF file's document load knows: loading (with a percent when the |
| `renderer/src/components/viewer/use-pdf-document.ts` | `PdfZoom` *(type)* | An explicit zoom in percent, or the automatic fit-width scale. |
| `renderer/src/components/viewer/use-pdf-document.ts` | `PdfPageRender` *(type)* | When to use: the PDF page hook reports whether a page is drawing, failed, or its scale. |
| `renderer/src/plugins/types.ts` | `PluginDefinition` *(type)* | A bundled code unit that registers modules. |
| `renderer/src/plugins/types.ts` | `ModuleDefinition` *(type)* | A user-facing feature with metadata and optional contributions. |
| `renderer/src/plugins/types.ts` | `ModuleContributions` *(type)* | The extension points a module can fill. |
| `renderer/src/plugins/types.ts` | `AgentPreset` *(type)* | A starting set of standing instructions for a new agent. |
| `renderer/src/plugins/types.ts` | `ViewContribution` *(type)* | A nav entry and the panel body it renders. |
| `renderer/src/plugins/types.ts` | `ToolPanelContribution` *(type)* | A tab in the right-hand tool panel. |
| `renderer/src/plugins/use-modules.ts` | `useModules` | Every module in the build, enabled or not. |
| `renderer/src/plugins/use-modules.ts` | `useEnabledViews` | Enabled views in display order. |
| `renderer/src/plugins/use-modules.ts` | `useEnabledToolPanels` | Enabled tool panels in display order. |
| `renderer/src/plugins/use-modules.ts` | `useAgentPresets` | Agent presets contributed by enabled modules. |
| `renderer/src/plugins/use-modules.ts` | `ResolvedModule` *(type)* | A module plus its resolved enablement for this user. |
| `renderer/src/plugins/use-modules.ts` | `ResolvedView` *(type)* | A view contribution with the module that owns it. |
| `renderer/src/plugins/use-modules.ts` | `ResolvedToolPanel` *(type)* | A tool panel contribution with the module that owns it. |
| `renderer/src/plugins/use-modules.ts` | `ResolvedAgentPreset` *(type)* | An agent preset with the module that owns it. |
| `renderer/src/stores/a2ui-feed.ts` | `loadTurnsFeed` | When to use: load a session's transcript together with its persisted A2UI |
| `renderer/src/stores/a2ui-feed.ts` | `turnsFeedPatch` | State patch that replaces a session's turns and merges its A2UI feed. |
| `renderer/src/stores/a2ui-feed.ts` | `dropA2uiSession` | State patch that drops one removed session's A2UI feed records. |
| `renderer/src/stores/a2ui-feed.ts` | `mergeFeedRecords` | Merge server-loaded records with live ones by id, oldest first. |
| `renderer/src/stores/a2ui-feed.ts` | `applyA2uiEvent` | When to use: fold one main-process A2UI feed event into the renderer store so |
| `renderer/src/stores/a2ui-feed.ts` | `createA2uiFeedActions` | Load a session's persisted A2UI feed and fold it into the store. |
| `renderer/src/stores/a2ui-feed.ts` | `A2uiFeedState` *(type)* | A2UI feed slices owned by the app store, keyed by session id. |
| `renderer/src/stores/a2ui-feed.ts` | `SessionTurnsFeed` *(type)* | One session's turns plus its persisted A2UI surfaces and actions. |
| `renderer/src/stores/app-state.ts` | `EMPTY_SESSION_FACETS` | An empty facet set: every session is shown. |
| `renderer/src/stores/app-state.ts` | `QuotedReply` *(type)* | The reply the composer is quoting: which session, who said it, and the text. |
| `renderer/src/stores/app-state.ts` | `BotProfilePatch` *(type)* | A partial update to an agent profile. |
| `renderer/src/stores/app-state.ts` | `BotUpdate` *(type)* | A partial update to an agent. |
| `renderer/src/stores/app-state.ts` | `SettingsTab` *(type)* | Every page reachable from the settings rail. |
| `renderer/src/stores/app-state.ts` | `SessionSort` *(type)* | The order sessions can be sorted in the Sessions view. |
| `renderer/src/stores/app-state.ts` | `SessionStatusFilter` *(type)* | The status facet applied on top of search, projects, and agents. |
| `renderer/src/stores/app-state.ts` | `SessionFacets` *(type)* | The active facets for the Sessions list. |
| `renderer/src/stores/app-state.ts` | `AppState` *(type)* | The renderer app state contract. |
| `renderer/src/stores/context-actions.ts` | `contextUsagePatch` | State patch replacing one session's context-usage read state. |
| `renderer/src/stores/context-actions.ts` | `settledCompactionPatch` | When to use: drop a finished live compaction once reloaded turns contain its |
| `renderer/src/stores/context-actions.ts` | `dropContextSession` | State patch dropping one removed session's context state. |
| `renderer/src/stores/context-actions.ts` | `refreshContextSoon` | When to use: schedule one coalesced context-usage refresh for a session, |
| `renderer/src/stores/context-actions.ts` | `createContextActions` | Context-usage reads and the manual compaction action. |
| `renderer/src/stores/context-actions.ts` | `ContextStoreState` *(type)* | The store slices context actions patch. |
| `renderer/src/stores/draft-store.ts` | `draftText` | The text a composer should start with; no entry reads as empty. |
| `renderer/src/stores/draft-store.ts` | `sessionAttachments` | The files a composer should show; no entry reads as empty. |
| `renderer/src/stores/draft-store.ts` | `useDraftStore` | Composer drafts and attachments, keyed by session id. Ephemeral. |
| `renderer/src/stores/draft-store.ts` | `DraftAttachment` *(type)* | A file attached in the composer, before it is sent with a prompt. |
| `renderer/src/stores/event-reducer.ts` | `applyEvent` | When to use: apply one streamed OpenCode event (a turn, tool call or run |
| `renderer/src/stores/event-reducer.ts` | `RunState` *(type)* | The run lifecycle shown for a session. |
| `renderer/src/stores/event-reducer.ts` | `ReducerState` *(type)* | The slice of state the event reducer owns. |
| `renderer/src/stores/event-reducer.ts` | `ReducerContext` *(type)* | The active agent for the session that produced the event. |
| `renderer/src/stores/harness-store.ts` | `stopHarnessStore` | Drop the state push subscription; used by tests that seed the store. |
| `renderer/src/stores/harness-store.ts` | `useHarnessStore` | Live harness version and update state shared by settings and the app notice. |
| `renderer/src/stores/harness-store.ts` | `HarnessAction` *(type)* | One renderer-initiated harness probe or upgrade action. |
| `renderer/src/stores/harness-store.ts` | `HarnessErrorSource` *(type)* | Which harness operation produced the current store error. |
| `renderer/src/stores/link-store.ts` | `useLinkStore` | Session links, keyed by the session you are chatting in. |
| `renderer/src/stores/link-store.ts` | `LinkDelivery` *(type)* | How a relayed message reaches a working session. |
| `renderer/src/stores/link-store.ts` | `SessionLink` *(type)* | One session linked to the chat you are working in. |
| `renderer/src/stores/schedule-store.ts` | `unreadCount` | Unread run notifications on one schedule. |
| `renderer/src/stores/schedule-store.ts` | `unreadForSession` | Schedules with an unread notification aimed at this session. |
| `renderer/src/stores/schedule-store.ts` | `EMPTY_ROW` | The neutral row state used before any action and for unknown rows. |
| `renderer/src/stores/schedule-store.ts` | `useScheduleStore` | The one home for schedule data; every schedule surface reads this store. |
| `renderer/src/stores/schedule-store.ts` | `ScheduleRowState` *(type)* | Per-row feedback the list needs; every other field comes from the schedule. |
| `renderer/src/stores/session-relay.ts` | `withOrigin` | Prefix a relayed message so the target can answer the session that sent it. |
| `renderer/src/stores/session-relay.ts` | `relayToSession` | Send a prompt to another session and track its run state here. |
| `renderer/src/stores/session-relay.ts` | `RelayOrigin` *(type)* | The session a relayed message came from. |
| `renderer/src/stores/session-tabs-store.ts` | `useSessionTabsStore` | The one pending Back-to-parent reveal the chat pane is working through. The |
| `renderer/src/stores/session-tabs-store.ts` | `AnchorRequest` *(type)* | A Back-to-parent request waiting for the parent's transcript to settle. The |
| `renderer/src/stores/store-utils.ts` | `messageOf` | Turn an unknown thrown value into a display string. |
| `renderer/src/stores/store-utils.ts` | `messageID` | Generate a server-valid message id, shared by the prompt and its optimistic row. |
| `renderer/src/stores/store-utils.ts` | `settle` | Run one store mutation and fold its result into state. |
| `renderer/src/stores/store-utils.ts` | `StoreSet` *(type)* | The state setter a store action module receives. |
| `renderer/src/stores/store-utils.ts` | `StoreGet` *(type)* | The state getter a store action module receives. |
| `renderer/src/stores/toolbox-run-store.ts` | `useToolboxRunStore` | Run state for the Toolbox, owned outside React so a slow run keeps its guard |
| `renderer/src/stores/toolbox-run-store.ts` | `ToolRunState` *(type)* | One tool's run panel state: the in-flight guard and the latest two results. |
| `renderer/src/stores/update-store.ts` | `stopUpdateStore` | Drop the state push subscription; used by tests that seed the store. |
| `renderer/src/stores/update-store.ts` | `useUpdateStore` | Live automatic-update state shared by the bottom-right toast and the Updates settings page. |
| `renderer/src/stores/update-store.ts` | `UpdateAction` *(type)* | One renderer-initiated update action; shared so toast and settings lock together. |
| `shared/a2ui-channel.ts` | `a2uiSurfaceFingerprint` | When to use: match a bridge-recorded surface with the inline tool call that |
| `shared/a2ui-channel.ts` | `formatA2uiActionPrompt` | When to use: turn a surface action into the typed prompt the owning session |
| `shared/a2ui-channel.ts` | `A2UI_MAX_ACTION_CHARS` | Largest serialized action payload a surface may submit. |
| `shared/a2ui-channel.ts` | `A2UI_MAX_SURFACES_PER_SESSION` | How many rendered surfaces the feed keeps per session. |
| `shared/a2ui-channel.ts` | `A2UI_MAX_ACTIONS_PER_SESSION` | How many submitted actions the feed keeps per session. |
| `shared/a2ui-channel.ts` | `a2uiActionSubmissionSchema` | Validate one structured action before the main process accepts it. |
| `shared/a2ui-channel.ts` | `a2uiActionRetrySchema` | Validate a retry of one failed action. |
| `shared/a2ui-channel.ts` | `A2uiSurfaceRecord` *(type)* | One validated render call the main-process bridge accepted for a session. |
| `shared/a2ui-channel.ts` | `A2uiActionStatus` *(type)* | Delivery state of one structured action. |
| `shared/a2ui-channel.ts` | `A2uiActionRecord` *(type)* | One structured surface action, persisted and addressed to its owning session. |
| `shared/a2ui-channel.ts` | `A2uiActionSubmission` *(type)* | What the renderer submits when a user acts on a surface. |
| `shared/a2ui-channel.ts` | `A2uiActionPayload` *(type)* | The parts of an action that make up the typed prompt the session receives. |
| `shared/a2ui-execute.ts` | `extractExecuteA2uiCalls` | When to use: recover validated A2UI render calls from the JavaScript passed |
| `shared/a2ui-execute.ts` | `a2uiRenderCalls` | When to use: turn a transcript tool part into the A2UI surfaces it asked to |
| `shared/a2ui-execute.ts` | `A2uiToolPartLike` *(type)* | The shape of a transcript tool part that {@link a2uiRenderCalls} reads. |
| `shared/a2ui-reference.ts` | `a2uiReference` | When to use: look up one catalog reference entry by name, case-insensitively. |
| `shared/a2ui-reference.ts` | `a2uiReferenceText` | When to use: render one component's exact props and minimal example for an agent. |
| `shared/a2ui-reference.ts` | `a2uiGroupReferenceText` | When to use: list one catalog group's entries with their props and examples. |
| `shared/a2ui-reference.ts` | `a2uiReferenceIndex` | When to use: render the compact A2UI catalog index for an agent's first lookup. |
| `shared/a2ui-reference.ts` | `A2UI_REFERENCE_GROUPS` | Catalog group order for reference listings. |
| `shared/a2ui-reference.ts` | `A2UI_REFERENCE` | Every allowlisted catalog component with its exact props and a minimal example. |
| `shared/a2ui-reference.ts` | `A2uiReferenceEntry` *(type)* | One catalog component's compact, on-demand reference entry. |
| `shared/a2ui-settings.ts` | `A2UI_CHOOSER_THRESHOLDS` | Confidence levels Jev must reach before an A2UI widget suggestion is accepted. |
| `shared/a2ui-settings.ts` | `DEFAULT_A2UI_CHOOSER_THRESHOLD` | Default chooser confidence when a workspace has not picked a level yet. |
| `shared/a2ui-settings.ts` | `a2uiChooserThresholdSchema` | Validate one persisted or submitted chooser threshold. |
| `shared/a2ui-settings.ts` | `setA2uiChooserSchema` | Validate enabling or disabling the Jev A2UI widget chooser. |
| `shared/a2ui-settings.ts` | `setA2uiChooserThresholdSchema` | Validate a widget-chooser confidence threshold change. |
| `shared/a2ui-settings.ts` | `A2uiChooserThreshold` *(type)* | One configurable A2UI widget-chooser confidence threshold. |
| `shared/a2ui-settings.ts` | `SetA2uiChooserInput` *(type)* | Inferred input for toggling the A2UI widget chooser. |
| `shared/a2ui-settings.ts` | `SetA2uiChooserThresholdInput` *(type)* | Inferred input for changing the A2UI chooser confidence threshold. |
| `shared/a2ui-transform.ts` | `filterA2uiRows` | When to use: apply the declarative filters of an A2UI DataTable to its rows. |
| `shared/a2ui-transform.ts` | `sortA2uiRows` | When to use: sort A2UI DataTable rows by one declared column, keeping the |
| `shared/a2ui-transform.ts` | `aggregateA2uiRows` | When to use: compute the declared sum, average, min, max or count aggregates |
| `shared/a2ui-transform.ts` | `A2uiFilterOp` *(type)* | Filter operators an A2UI data table may ask for; no expressions or code. |
| `shared/a2ui-transform.ts` | `A2uiAggregateOp` *(type)* | Aggregate operators an A2UI data table may show above its rows. |
| `shared/a2ui-transform.ts` | `A2uiFilter` *(type)* | One declarative filter on a table column. |
| `shared/a2ui-transform.ts` | `A2uiSort` *(type)* | One declarative sort on a table column. |
| `shared/a2ui-transform.ts` | `A2uiAggregate` *(type)* | One declared aggregate to compute over the filtered rows. |
| `shared/a2ui-transform.ts` | `A2uiAggregateValue` *(type)* | One computed aggregate to display above a table. |
| `shared/a2ui-transform.ts` | `A2uiRow` *(type)* | A table row: a plain record of cell values. |
| `shared/a2ui.ts` | `isA2uiIdentifier` | When to use: checking component ids before a payload reaches the renderer; |
| `shared/a2ui.ts` | `checkA2uiRenderBudget` | Check a parsed render call against the payload, component-count, surface-count |
| `shared/a2ui.ts` | `parseA2uiRenderInput` | Parse and budget-check `a2ui_render` tool input; null when it is not renderable. |
| `shared/a2ui.ts` | `isA2uiRenderTool` | True for the agent tool name OpenCode exposes for the `a2ui` bridge, however it is prefixed. |
| `shared/a2ui.ts` | `A2UI_PROTOCOL_VERSION` | Protocol version every generated surface and message must declare. |
| `shared/a2ui.ts` | `A2UI_IDENTIFIER_HINT` | Agent-facing component-id rule matching the renderer's UAX #31 check. |
| `shared/a2ui.ts` | `A2UI_SURFACE_SCOPE_HINT` | Agent-facing rule that every render call is a self-contained surface batch. |
| `shared/a2ui.ts` | `A2UI_CATALOG_ID` | Catalog id the renderer registers and every surface must ask for. |
| `shared/a2ui.ts` | `A2UI_MAX_MESSAGES` | Largest message batch one render call may carry. |
| `shared/a2ui.ts` | `A2UI_MAX_COMPONENTS` | Largest number of components one render call may define or update. |
| `shared/a2ui.ts` | `A2UI_MAX_INPUT_CHARS` | Largest serialized payload one render call may carry. |
| `shared/a2ui.ts` | `A2UI_MAX_SURFACES` | Largest number of surfaces one render call may create. |
| `shared/a2ui.ts` | `A2UI_COMPONENT_GROUPS` | Catalog entries by role, matching the catalog modules and docs. |
| `shared/a2ui.ts` | `A2UI_COMPONENT_NAMES` | The allowlisted catalog components an agent may name, flattened in catalog order. |
| `shared/a2ui.ts` | `a2uiRenderInputSchema` | The input the agent's `a2ui_render` tool accepts. |
| `shared/a2ui.ts` | `A2uiGroup` *(type)* | One catalog group id. |
| `shared/a2ui.ts` | `A2uiComponentName` *(type)* | One allowlisted component name. |
| `shared/a2ui.ts` | `A2uiRenderInput` *(type)* | Parsed `a2ui_render` tool input. |
| `shared/a2ui.ts` | `A2uiBudgetResult` *(type)* | Outcome of checking one render call against the shared safety budgets. |
| `shared/api.ts` | `DesktopApi` *(type)* | The narrow IPC surface exposed to the renderer as window.api. |
| `shared/browser.ts` | `browserSessionKey` | Normalize a session id into the browser manager's stable map key. |
| `shared/browser.ts` | `resolveBrowserUrl` | When to use: the address bar and the agent navigate tool — turn a URL, host |
| `shared/browser.ts` | `DEFAULT_BROWSER_SESSION` | The session key for browser work when no session has been selected yet. |
| `shared/browser.ts` | `EMPTY_BROWSER_STATE` | The starting state before any page has loaded. |
| `shared/browser.ts` | `BrowserHumanRequest` *(type)* | A pending human-in-the-loop request shown in the Browser panel. |
| `shared/browser.ts` | `BrowserHumanResult` *(type)* | What a human-in-the-loop request ends with. |
| `shared/browser.ts` | `BrowserHumanRequestInput` *(type)* | What the agent's request_human tool asks the browser to do. |
| `shared/browser.ts` | `BrowserHumanReplyInput` *(type)* | What the panel sends back when the person finishes or cancels. |
| `shared/browser.ts` | `BrowserControl` *(type)* | Who controls a session's browser: the agent's tools, or the person at the panel. |
| `shared/browser.ts` | `BrowserState` *(type)* | What the embedded browser shows and the toolbar can offer. |
| `shared/browser.ts` | `BrowserBounds` *(type)* | A native browser view rect in window CSS pixels. |
| `shared/browser.ts` | `BrowserAction` *(type)* | The toolbar commands the renderer may ask the main process to run. |
| `shared/browser.ts` | `BrowserStateUpdate` *(type)* | One session's state push; the renderer filters out other sessions. |
| `shared/browser.ts` | `BrowserHumanRequestEvent` *(type)* | One session's human-in-the-loop request push, so the panel can reveal it. |
| `shared/channel.ts` | `resolveAppChannel` | Classify a build from its packaging state and version. |
| `shared/channel.ts` | `channelLabelKey` | Label key for the channel badge, or null on the stable channel. |
| `shared/channel.ts` | `channelDataFolder` | Per-channel data folder under appData. |
| `shared/channel.ts` | `channelAppId` | AppUserModelId and installer appId, distinct per channel for side-by-side installs. |
| `shared/channel.ts` | `defaultUpdateChannel` | Default automatic-update channel for a build. |
| `shared/channel.ts` | `channelBrokerPort` | MCP broker proxy port for one channel; stable keeps the documented port. |
| `shared/channel.ts` | `BROKER_PROXY_PORT` | Stable MCP broker proxy port; dev and beta use neighboring ports to coexist. |
| `shared/channel.ts` | `AppChannel` *(type)* | Which build channel this process is running as. |
| `shared/channel.ts` | `ChannelLabelKey` *(type)* | Label keys for the visible channel badge, or null for stable builds. |
| `shared/chat-contracts.ts` | `chatParticipantSchema` | One invited participant, shared by chat and project contracts. |
| `shared/chat-contracts.ts` | `chatTeamRefSchema` | A team reference carried by a chat or project. |
| `shared/chat-contracts.ts` | `createChatSchema` | Validate a new chat and its invited participants. |
| `shared/chat-contracts.ts` | `chatIDSchema` | Validate a chat-scoped request. |
| `shared/chat-contracts.ts` | `convertSessionSchema` | Validate turning a one-agent session into one with a roster. |
| `shared/chat-contracts.ts` | `updateChatParticipantsSchema` | Validate a roster edit on an existing chat. |
| `shared/chat-contracts.ts` | `switchTeamSchema` | Validate switching a session to a team. |
| `shared/chat-contracts.ts` | `CreateChatParticipant` *(type)* | One invited participant as the renderer sends it. |
| `shared/chat-contracts.ts` | `CreateChatInput` *(type)* | Inferred input for opening a chat. |
| `shared/chat-contracts.ts` | `ConvertSessionInput` *(type)* | Inferred input for giving a session a roster. |
| `shared/chat-contracts.ts` | `UpdateChatParticipantsInput` *(type)* | Inferred input for editing a chat roster. |
| `shared/chat-contracts.ts` | `SwitchTeamInput` *(type)* | Inferred input for switching a session to a team. |
| `shared/chat-types.ts` | `ChatParticipant` *(type)* | Who can be handed work in a chat: an app agent or an OpenCode agent. |
| `shared/chat-types.ts` | `ChatTeamRef` *(type)* | A team that seeded a chat, snapshotted so a later rename or delete still shows. |
| `shared/chat-types.ts` | `Chat` *(type)* | A conversation with invited participants and its own workspace. |
| `shared/chat-types.ts` | `CreatedChat` *(type)* | A new chat plus the session that runs it. |
| `shared/context-types.ts` | `TokenCounts` *(type)* | Provider token counts for one request or compaction. |
| `shared/context-types.ts` | `TokenUsage` *(type)* | Provider-reported cost and token counts, when a request carries them. |
| `shared/context-types.ts` | `CompactionReason` *(type)* | Why a compaction ran. |
| `shared/context-types.ts` | `CompactionStatus` *(type)* | Lifecycle of one compaction message or live compaction. |
| `shared/context-types.ts` | `CompactionInfo` *(type)* | One compaction event or persisted compaction message. |
| `shared/context-types.ts` | `ContextCacheTokens` *(type)* | Token counts for one cache bucket. |
| `shared/context-types.ts` | `ContextPromptPart` *(type)* | One prompt segment: a system block or one tool definition. |
| `shared/context-types.ts` | `ContextBucketItem` *(type)* | One item inside a context bucket. |
| `shared/context-types.ts` | `ContextBucket` *(type)* | A group of context content, such as messages, skills or the compaction checkpoint. |
| `shared/context-types.ts` | `ContextStep` *(type)* | One measured request step in the session's active epoch. |
| `shared/context-types.ts` | `ContextWindow` *(type)* | The model's window size and where compaction sits along it. |
| `shared/context-types.ts` | `ContextUsage` *(type)* | The active epoch's context-window occupancy and content breakdown. |
| `shared/context-types.ts` | `LiveCompaction` *(type)* | The in-flight or just-finished compaction the renderer heard over SSE. |
| `shared/context-types.ts` | `ContextLoad` *(type)* | How one session's context-usage read stands. |
| `shared/contracts.ts` | `modelRefSchema` | Validate a provider/model reference at the IPC boundary. |
| `shared/contracts.ts` | `createBotSchema` | Validate a new bot name and optional standing instructions. |
| `shared/contracts.ts` | `updateBotSchema` | Validate an agent profile update. |
| `shared/contracts.ts` | `createSessionSchema` | Validate a session creation request. |
| `shared/contracts.ts` | `sessionIDSchema` | Validate a session-scoped IPC input. |
| `shared/contracts.ts` | `botIDSchema` | Validate a bot-scoped IPC input. |
| `shared/contracts.ts` | `promptSchema` | Validate a prompt before it reaches the agent. |
| `shared/contracts.ts` | `inboxDeliverySchema` | Validate changing a pending message's delivery mode. |
| `shared/contracts.ts` | `setModelSchema` | Validate a session model switch. |
| `shared/contracts.ts` | `setAgentSchema` | Validate a session agent switch. |
| `shared/contracts.ts` | `renameSessionSchema` | Validate a session rename request. |
| `shared/contracts.ts` | `permissionReplySchema` | Validate an approval decision. |
| `shared/contracts.ts` | `CreateBotInput` *(type)* | Inferred input for creating a bot. |
| `shared/contracts.ts` | `UpdateBotInput` *(type)* | Inferred input for updating an agent profile. |
| `shared/contracts.ts` | `CreateSessionInput` *(type)* | Inferred input for creating a session. |
| `shared/contracts.ts` | `PromptInput` *(type)* | Inferred input for sending a prompt. |
| `shared/contracts.ts` | `SetModelInput` *(type)* | Inferred input for switching a session model. |
| `shared/contracts.ts` | `SetAgentInput` *(type)* | Inferred input for switching a session agent. |
| `shared/contracts.ts` | `RenameSessionInput` *(type)* | Inferred input for renaming a session. |
| `shared/contracts.ts` | `PermissionReplyInput` *(type)* | Inferred input for replying to a permission request. |
| `shared/events.ts` | `ToolUpdate` *(type)* | A partial tool update merged into an existing tool part. |
| `shared/events.ts` | `AppEvent` *(type)* | The normalized event union the renderer consumes. |
| `shared/fork-contracts.ts` | `createForkSchema` | Validate a request to copy a session into an independently running fork. |
| `shared/fork-contracts.ts` | `forgetForkSchema` | Validate a fork id whose source link is being removed. |
| `shared/fork-contracts.ts` | `CreateForkInput` *(type)* | Inferred input for creating a fork. |
| `shared/fork-contracts.ts` | `ForgetForkInput` *(type)* | Inferred input for forgetting a fork's source link. |
| `shared/fork-types.ts` | `SessionForkMode` *(type)* | How a fork's history was prepared before the caller received it. |
| `shared/fork-types.ts` | `CreatedFork` *(type)* | A created fork and the mode that actually applies. It can differ from the |
| `shared/fork-types.ts` | `SessionFork` *(type)* | The app-owned link from a fork back to the session it was copied from. |
| `shared/git.ts` | `GitChange` *(type)* | One uncommitted change in a workspace, as the Changes panel lists it. |
| `shared/git.ts` | `GitChangesResult` *(type)* | The change list plus whether the workspace is a git repository at all. |
| `shared/git.ts` | `GitDiff` *(type)* | One file's diff: unified patch text, or a note when git has none to show. |
| `shared/git.ts` | `TurnFileDiff` *(type)* | One file's change between two OpenCode snapshots, as a reply made it. |
| `shared/handoff-contracts.ts` | `handoffBriefSchema` | Validate a handoff brief before it is written into a project. |
| `shared/handoff-contracts.ts` | `HandoffBriefInput` *(type)* | Inferred input for writing a handoff brief. |
| `shared/harness.ts` | `compareHarnessVersions` | Compare two semantic version strings; malformed values compare equal. |
| `shared/harness.ts` | `classifyHarnessHealth` | Classify a probed harness version against the minimum and latest versions. |
| `shared/harness.ts` | `OPENCODE_MIN_VERSION` | Minimum OpenCode version this build of Agent_ supports. |
| `shared/harness.ts` | `OPENCODE_INSTALL_COMMAND` | Install command shown when OpenCode is missing. |
| `shared/harness.ts` | `OPENCODE_INSTALL_URL` | Documentation page linked when OpenCode is missing. |
| `shared/harness.ts` | `HarnessId` *(type)* | Harness identifiers known to settings. |
| `shared/harness.ts` | `HarnessHealth` *(type)* | Health of an installed harness relative to Agent_'s bounds. |
| `shared/harness.ts` | `OpenCodeProbeResult` *(type)* | Result of probing the installed OpenCode CLI. |
| `shared/harness.ts` | `HarnessStatus` *(type)* | Version and update status for one agent harness. |
| `shared/harness.ts` | `HarnessSnapshot` *(type)* | All harness statuses shown under Settings > Harnesses. |
| `shared/labels.ts` | `label` | Resolve a label, interpolating `{name}` placeholders. |
| `shared/labels.ts` | `LabelKey` *(type)* | Every user-facing string this build can render. |
| `shared/mcp-settings.ts` | `mcpServerConfigSchema` | Validate one app-owned MCP server definition, including OAuth references. |
| `shared/mcp-settings.ts` | `setMcpServerEnabledSchema` | Validate an MCP server enablement change. |
| `shared/mcp-settings.ts` | `setMcpDiscoveredSchema` | Validate an OpenCode-installed server's disable override. |
| `shared/mcp-settings.ts` | `addMcpServerSchema` | Validate a new MCP server; a local one needs a command, a remote one a URL. |
| `shared/mcp-settings.ts` | `presetSelectionSchema` | Validate one product chosen when applying a preset. |
| `shared/mcp-settings.ts` | `applyMcpPresetSchema` | Validate an MCP preset application, optionally limited to chosen products. |
| `shared/mcp-settings.ts` | `mcpEnvStatusSchema` | Validate an env-status query, optionally for one preset's servers. |
| `shared/mcp-settings.ts` | `setMcpPresetEnabledSchema` | Validate switching a shipped preset's members on or off. |
| `shared/mcp-settings.ts` | `setMcpClientIdSchema` | Validate storing one public client ID on a preset's members. |
| `shared/mcp-settings.ts` | `mcpAuthStartSchema` | Validate starting sign-in for one server in one workspace. |
| `shared/mcp-settings.ts` | `mcpAuthStatusSchema` | Validate a sign-in state query for one attempt. |
| `shared/mcp-settings.ts` | `mcpAuthCompleteSchema` | Validate submitting the pasted code for one attempt. |
| `shared/mcp-settings.ts` | `mcpAuthCancelSchema` | Validate abandoning one attempt. |
| `shared/mcp-settings.ts` | `mcpBrokerAuthorizeSchema` | Validate a brokered sign-in: the app runs the OAuth itself for a preset server, |
| `shared/mcp-settings.ts` | `SetMcpServerEnabledInput` *(type)* | Inferred input for toggling an app-owned MCP server. |
| `shared/mcp-settings.ts` | `SetMcpDiscoveredInput` *(type)* | Inferred input for toggling an OpenCode-installed MCP server. |
| `shared/mcp-settings.ts` | `AddMcpServerInput` *(type)* | Inferred input for adding an app-owned MCP server. |
| `shared/mcp-settings.ts` | `ApplyMcpPresetInput` *(type)* | Inferred input for applying an MCP preset. |
| `shared/mcp.ts` | `splitCommand` | Split a command line into argv, honouring single/double quotes and backslash. |
| `shared/mcp.ts` | `McpServerState` *(type)* | Where one MCP server stands as OpenCode reports it. |
| `shared/mcp.ts` | `McpServerInfo` *(type)* | One MCP server as the tools column lists it. |
| `shared/mcp.ts` | `McpAuthAttempt` *(type)* | One OAuth sign-in attempt the app started for an MCP server. |
| `shared/mcp.ts` | `McpAuthState` *(type)* | Where one sign-in attempt stands. |
| `shared/mcp.ts` | `McpAuthStatus` *(type)* | A sign-in attempt's state, with a reason only when it failed. |
| `shared/mcp.ts` | `McpTransport` *(type)* | How a server is reached: a local command or a remote URL. |
| `shared/mcp.ts` | `McpServerConfig` *(type)* | One MCP server the app owns and can write into a workspace config. |
| `shared/mcp.ts` | `McpOpenCodeServer` *(type)* | One server installed in OpenCode's own config, as the app can see it. |
| `shared/mcp.ts` | `McpPreset` *(type)* | A shipped group of servers that can be applied in one action. |
| `shared/model-types.ts` | `ModelRef` *(type)* | A provider/model pair used by sessions, prompts and diagnostics. |
| `shared/oauth.ts` | `credentialEnvNames` | Env names for a credential id. |
| `shared/oauth.ts` | `oauthSchema` | Validate the OAuth block a stored server config may carry. |
| `shared/oauth.ts` | `saveCredentialSchema` | Validate a credential save; an id replaces an existing profile. |
| `shared/oauth.ts` | `removeCredentialSchema` | Validate removing a stored credential. |
| `shared/oauth.ts` | `OAuthMode` *(type)* | How one remote server authenticates. |
| `shared/oauth.ts` | `McpOAuthConfig` *(type)* | How one remote server authenticates. |
| `shared/oauth.ts` | `CredentialProfile` *(type)* | A credential the app stores; the secret itself never lives here. |
| `shared/oauth.ts` | `EnvSource` *(type)* | Where a static server's env vars come from right now. |
| `shared/oauth.ts` | `EnvRequirement` *(type)* | Which env vars a static server needs, and whether each resolves. |
| `shared/oauth.ts` | `SaveCredentialInput` *(type)* | Inferred input for saving a credential. |
| `shared/permissions.ts` | `PermissionEffect` *(type)* | How a permission rule handles a matching action and resource. |
| `shared/permissions.ts` | `PermissionRule` *(type)* | One ordered OpenCode permission rule; later matching rules override earlier ones. |
| `shared/preset-settings.ts` | `presetInstallModeSchema` | How a shipped team preset gets installed: when first picked, or at app startup. |
| `shared/preset-settings.ts` | `setPresetTeamModeSchema` | Validate a change to how a shipped team preset is installed. |
| `shared/preset-settings.ts` | `PresetInstallMode` *(type)* | How a shipped team preset gets installed. |
| `shared/preset-settings.ts` | `SetPresetTeamModeInput` *(type)* | Inferred input for changing how a shipped team preset is installed. |
| `shared/project-contracts.ts` | `createProjectSchema` | Validate a new project; the folder must be absolute and exist. |
| `shared/project-contracts.ts` | `updateProjectSchema` | Validate a project edit; absent fields are unchanged. |
| `shared/project-contracts.ts` | `moveSessionToProjectSchema` | Validate moving a session into a project. |
| `shared/project-contracts.ts` | `projectIDSchema` | Validate a project-scoped request. |
| `shared/project-contracts.ts` | `removeProjectSchema` | Validate deleting a project and choosing what happens to its contents. |
| `shared/project-contracts.ts` | `CreateProjectInput` *(type)* | Inferred input for creating a project. |
| `shared/project-contracts.ts` | `UpdateProjectInput` *(type)* | Inferred input for editing a project. |
| `shared/project-contracts.ts` | `RemoveProjectInput` *(type)* | Inferred input for deleting a project and its contents. |
| `shared/project-contracts.ts` | `MoveSessionToProjectInput` *(type)* | Inferred input for moving a session into a project. |
| `shared/project-types.ts` | `ProjectTeamRef` *(type)* | A team attached to a project, snapshotted so a later rename or delete still shows. |
| `shared/project-types.ts` | `Project` *(type)* | A user project: a real folder with its own repo, teams, and shared agent pool. |
| `shared/prompt-types.ts` | `MessageDelivery` *(type)* | How a queued message reaches a working session. |
| `shared/prompt-types.ts` | `PromptFileSource` *(type)* | Where an attached file's bytes live: inline in the prompt, or at a URI. |
| `shared/prompt-types.ts` | `PromptFile` *(type)* | One file attached to a prompt. |
| `shared/prompt-types.ts` | `PromptOptions` *(type)* | The extra routing a prompt can carry beyond its text. |
| `shared/prompt-types.ts` | `PendingMessage` *(type)* | One undelivered user message waiting in a session's inbox. |
| `shared/reply-text-settings.ts` | `replyTextSizeSchema` | Validate one reply detail text-size preference stored on disk. |
| `shared/reply-text-settings.ts` | `setReplyTextSizeSchema` | Validate a change to one reply detail's text size. |
| `shared/reply-text-settings.ts` | `replyHighlightSchema` | Validate one reply highlight preset stored on disk. |
| `shared/reply-text-settings.ts` | `setReplyHighlightSchema` | Validate a change to the reply highlight preset. |
| `shared/reply-text-settings.ts` | `ReplyTextSize` *(type)* | Text size choices for the detail parts of an agent reply. |
| `shared/reply-text-settings.ts` | `ReplyTextTarget` *(type)* | Which detail part of an agent reply a text-size preference applies to. |
| `shared/reply-text-settings.ts` | `ReplyHighlight` *(type)* | Highlight presets for reply structure: headings, labels, emphasis and list markers. |
| `shared/role-contracts.ts` | `toolPermissionSchema` | Validate one role tool permission. |
| `shared/role-contracts.ts` | `roleToolPolicySchema` | Validate a role's tool policy. |
| `shared/role-contracts.ts` | `createRoleSchema` | Validate a new role. |
| `shared/role-contracts.ts` | `updateRoleSchema` | Validate a role update. |
| `shared/role-contracts.ts` | `roleIDSchema` | Validate a role-scoped request. |
| `shared/role-contracts.ts` | `CreateRoleInput` *(type)* | Inferred input for creating a role. |
| `shared/role-contracts.ts` | `UpdateRoleInput` *(type)* | Inferred input for updating a role. |
| `shared/roles.ts` | `roleName` | Human-readable name for a role slug. |
| `shared/roles.ts` | `buildDefaultRoles` | Build the shipped role library. |
| `shared/roles.ts` | `ROLE_TOOLS` | The tool capabilities a role can set defaults for. |
| `shared/roles.ts` | `DEFAULT_ROLE_TOOLS` | The starting tool policy for a new role. |
| `shared/roles.ts` | `AGENT_ROLES` | The canonical icon role slugs, in display order. |
| `shared/roles.ts` | `DEFAULT_ROLE_ID` | The role used when an agent has no explicit role. |
| `shared/roles.ts` | `RoleTool` *(type)* | A capability that a role can expose to its agents by default. |
| `shared/run-failure.ts` | `isQuotaFailure` | Whether a failure means a model's allowance ran out rather than the request |
| `shared/run-failure.ts` | `RunFailure` *(type)* | The structured failure OpenCode reports when a session execution fails. |
| `shared/schedule-proposal-types.ts` | `ScheduleProposalStatus` *(type)* | Where an agent's request to create a schedule stands after review. |
| `shared/schedule-proposal-types.ts` | `ScheduleProposal` *(type)* | An agent's request to create a schedule, waiting for a person to approve it. |
| `shared/schedule-proposal-types.ts` | `ProposeScheduleInput` *(type)* | An agent's request to create a schedule, before the review queue stores it. |
| `shared/schedule-proposal-types.ts` | `RepinScheduleProposalInput` *(type)* | A reviewer's request to move a pending tool proposal onto the current version. |
| `shared/schedule-proposal-types.ts` | `DecideScheduleProposalInput` *(type)* | A reviewer's approve or reject decision on one pending schedule proposal. |
| `shared/schedule-types.ts` | `ScheduleStatus` *(type)* | How the last run ended, or that it is still under way. |
| `shared/schedule-types.ts` | `ScheduleRunStatus` *(type)* | How one recorded run ended; running covers a run that has not settled. |
| `shared/schedule-types.ts` | `ScheduleRunKind` *(type)* | Whether a run sends an agent prompt or executes a toolbox tool. |
| `shared/schedule-types.ts` | `ReportMode` *(type)* | How a finished run reaches the chosen report session. |
| `shared/schedule-types.ts` | `ScheduleRunUsage` *(type)* | What one run spent, summed from the turns it produced. |
| `shared/schedule-types.ts` | `ScheduleRun` *(type)* | One database-backed run, independent of the session transcript. |
| `shared/schedule-types.ts` | `ScheduleNotification` *(type)* | One finished-run notification attached to a schedule and a target session. |
| `shared/schedule-types.ts` | `ScheduleRecord` *(type)* | One persisted schedule: an agent prompt or a toolbox tool on a five-field cron cadence. |
| `shared/schedule-types.ts` | `Schedule` *(type)* | A schedule as the renderer sees it: persisted fields plus live timing. |
| `shared/schedule-types.ts` | `EstimateScheduleInput` *(type)* | What a pre-save estimate needs: who runs it, what it says, and how often. |
| `shared/schedule-types.ts` | `ScheduleEstimate` *(type)* | One projected run's tokens and cost, from history or the model's price. |
| `shared/schedule-types.ts` | `ScheduleSettingsInput` *(type)* | Settings a create and a change accept with the same meaning. |
| `shared/schedule-types.ts` | `CreateScheduleInput` *(type)* | Create a schedule; enabled defaults to true. |
| `shared/schedule-types.ts` | `UpdateScheduleInput` *(type)* | Change one schedule; omitted fields keep their value. |
| `shared/screen-settings.ts` | `resolveScreenSettings` | When to use: filling missing or partial screen settings with production |
| `shared/screen-settings.ts` | `applyScreenSettingsPatch` | When to use: applying a validated settings patch over current screen |
| `shared/screen-settings.ts` | `SCREEN_THRESHOLD_KEYS` | Threshold keys the screen policy reads; each can be tuned from settings. |
| `shared/screen-settings.ts` | `SCREEN_PROBABILITY_THRESHOLDS` | Coarse confidence levels the settings UI offers for probability thresholds. |
| `shared/screen-settings.ts` | `SCREEN_EXFIL_THRESHOLDS` | Exfiltration score levels (0-4 scale) the settings UI offers. |
| `shared/screen-settings.ts` | `DEFAULT_SCREEN_THRESHOLDS` | When to use: starting from the production screen configuration when no saved settings exist. |
| `shared/screen-settings.ts` | `DEFAULT_SCREEN_SETTINGS` | When to use: starting from screening fully enabled with the production thresholds. |
| `shared/screen-settings.ts` | `screenThresholdsSchema` | Validate one complete persisted threshold object. |
| `shared/screen-settings.ts` | `screenThresholdsPatchSchema` | Validate a partial threshold update. |
| `shared/screen-settings.ts` | `screenSettingsSchema` | Validate the persisted screen settings block. |
| `shared/screen-settings.ts` | `screenSettingsPatchSchema` | Validate a partial screen settings update sent over IPC. |
| `shared/screen-settings.ts` | `ScreenThresholdKey` *(type)* | One screen policy threshold name. |
| `shared/screen-settings.ts` | `ScreenThresholds` *(type)* | When to use: reading or patching the review gates the screen policy applies to detector scores. |
| `shared/screen-settings.ts` | `ScreenSettings` *(type)* | When to use: toggling screening as a whole or partially per detector and deterministic check. |
| `shared/screen-settings.ts` | `ScreenSettingsPatch` *(type)* | When to use: partially updating screen settings from the settings UI or IPC. |
| `shared/screen-settings.ts` | `ScreenCheckInfo` *(type)* | When to use: showing one deterministic check in the settings UI. |
| `shared/settings.ts` | `settingsSchema` | Validate persisted user settings read from disk. |
| `shared/settings.ts` | `setModuleSchema` | Validate a module enablement change. |
| `shared/settings.ts` | `setEnabledSchema` | Validate a preference that is one on/off switch. |
| `shared/settings.ts` | `setAvatarPackSchema` | Validate an avatar-pack enablement change. |
| `shared/settings.ts` | `setDefaultAvatarPackSchema` | Validate a default avatar-pack change. |
| `shared/settings.ts` | `setDefaultAvatarBackgroundSchema` | Validate a default avatar-background change. |
| `shared/settings.ts` | `setAgentDefaultsSchema` | Validate a change to the global model defaults. |
| `shared/settings.ts` | `setWorkspaceRootSchema` | Validate a change to the workspace parent folder; null restores the default. |
| `shared/settings.ts` | `setImagesRootSchema` | Validate a change to the images folder; null restores the default. |
| `shared/settings.ts` | `setTerminalPaletteSchema` | Validate a terminal palette change. |
| `shared/settings.ts` | `TerminalPalette` *(type)* | The terminal ANSI palette: the muted default or the vivid alternative. |
| `shared/settings.ts` | `Settings` *(type)* | Persisted per-user settings; module and agent overrides start empty. |
| `shared/settings.ts` | `SetModuleInput` *(type)* | Inferred input for toggling a module. |
| `shared/settings.ts` | `SetOpenCodeAgentsInput` *(type)* | Inferred input for toggling a boolean preference. |
| `shared/settings.ts` | `SetAvatarPackInput` *(type)* | Inferred input for toggling an avatar pack. |
| `shared/settings.ts` | `SetDefaultAvatarPackInput` *(type)* | Inferred input for choosing the default avatar pack. |
| `shared/settings.ts` | `SetDefaultAvatarBackgroundInput` *(type)* | Inferred input for choosing the default avatar background. |
| `shared/settings.ts` | `SetAgentDefaultsInput` *(type)* | Inferred input for changing the global model defaults. |
| `shared/settings.ts` | `SetWorkspaceRootInput` *(type)* | Inferred input for changing the workspace parent folder. |
| `shared/settings.ts` | `SetTerminalPaletteInput` *(type)* | Inferred input for changing the terminal palette. |
| `shared/skills.ts` | `skillByID` | Look up a skill by id. |
| `shared/skills.ts` | `resolveSkills` | Resolve a list of skill ids, dropping unknown ones. |
| `shared/skills.ts` | `AGENT_SKILLS` | The skills an agent can add; roles reference the same ids. |
| `shared/skills.ts` | `AgentSkill` *(type)* | A capability an agent can add on top of its role. |
| `shared/spend.ts` | `SpendMode` *(type)* | How a chat spends: free models by default, paid when asked. |
| `shared/team-contracts.ts` | `teamMemberSchema` | One invited member of a team, sent from the renderer. |
| `shared/team-contracts.ts` | `createTeamSchema` | Validate a new team and its roster. |
| `shared/team-contracts.ts` | `updateTeamSchema` | Validate a team edit; absent fields are unchanged. |
| `shared/team-contracts.ts` | `teamIDSchema` | Validate a team-scoped request. |
| `shared/team-contracts.ts` | `installTeamPresetSchema` | Validate installing one shipped team preset. |
| `shared/team-contracts.ts` | `CreateTeamInput` *(type)* | Inferred input for creating a team. |
| `shared/team-contracts.ts` | `UpdateTeamInput` *(type)* | Inferred input for editing a team. |
| `shared/team-contracts.ts` | `InstallTeamPresetInput` *(type)* | Inferred input for installing a shipped team preset. |
| `shared/team-presets.ts` | `teamPreset` | One shipped preset by id, or undefined for an unknown id. |
| `shared/team-presets.ts` | `botPresetID` | The tag a preset bot carries, so reinstalling reuses it instead of duplicating. |
| `shared/team-presets.ts` | `DEVELOPMENT_PRESET_ID` | The id of the shipped development team preset. |
| `shared/team-presets.ts` | `DEVELOPMENT_TEAM_PRESET` | The development team: Builder leads and implements, Architect designs, |
| `shared/team-presets.ts` | `TEAM_PRESETS` | Every shipped team preset, in display order. |
| `shared/team-presets.ts` | `TeamPresetMember` *(type)* | One member of a shipped team preset, created as an app agent on first install. |
| `shared/team-presets.ts` | `TeamPreset` *(type)* | A shipped team blueprint: a name, a brief, and the agents it creates. |
| `shared/team-types.ts` | `TeamMember` *(type)* | One member of a team: an app agent or an OpenCode agent. |
| `shared/team-types.ts` | `Team` *(type)* | A named roster plus the brief that tells a chat what the team is for. |
| `shared/terminal.ts` | `TerminalTarget` *(type)* | The workspace a terminal runs in: exactly one agent or chat. |
| `shared/terminal.ts` | `TerminalTabInfo` *(type)* | One terminal tab in a workspace. |
| `shared/terminal.ts` | `TerminalCreateInput` *(type)* | Create a terminal tab in one workspace. |
| `shared/terminal.ts` | `TerminalAttachInput` *(type)* | Attach a screen to an existing tab, sizing the shell to fit it. |
| `shared/terminal.ts` | `TerminalOpened` *(type)* | The tab's current state, replayed when the pane mounts again. |
| `shared/terminal.ts` | `TerminalDataEvent` *(type)* | One chunk of terminal output. |
| `shared/terminal.ts` | `TerminalExitEvent` *(type)* | The shell ended; the pane offers a restart. |
| `shared/terminal.ts` | `TerminalActivityEvent` *(type)* | A background shell produced output; the strip marks it unread. |
| `shared/tool-base-types.ts` | `ToolRuntime` *(type)* | How a tool's entry file is executed: Electron's Node or the platform shell. |
| `shared/tool-base-types.ts` | `ToolProperty` *(type)* | One named input a tool accepts, described as a JSON-schema property. |
| `shared/tool-base-types.ts` | `ToolInputs` *(type)* | The JSON-schema object a tool uses to describe its inputs. |
| `shared/tool-base-types.ts` | `ToolOutput` *(type)* | The shape a tool writes to stdout. |
| `shared/tool-base-types.ts` | `ToolVerdict` *(type)* | The reuse decision for a proposed tool. |
| `shared/tool-proposal-types.ts` | `ToolProposalKind` *(type)* | Whether a proposal creates a tool or changes an existing one. |
| `shared/tool-proposal-types.ts` | `ToolProposalStatus` *(type)* | Where a proposal stands after review. |
| `shared/tool-proposal-types.ts` | `ToolProposal` *(type)* | An agent's proposed tool, waiting for a person to review the code. |
| `shared/tool-proposal-types.ts` | `ToolProposalSummary` *(type)* | A list row without the code; codeBytes lets the UI show size. |
| `shared/tool-proposal-types.ts` | `ProposeToolInput` *(type)* | An agent's request to propose a new tool or a new version, before review. |
| `shared/tool-proposal-types.ts` | `DecideToolProposalInput` *(type)* | A reviewer's approve or reject decision on one pending proposal. |
| `shared/tool-types.ts` | `ToolScope` *(type)* | Whether a tool is available to every project or scoped to one. |
| `shared/tool-types.ts` | `ToolManifest` *(type)* | The persisted contract of one versioned tool, stored beside its code. |
| `shared/tool-types.ts` | `ToolUsage` *(type)* | One tool's lifetime counters, aggregated across versions. |
| `shared/tool-types.ts` | `ToolSummary` *(type)* | The short list row the Toolbox shows without reading any code. |
| `shared/tool-types.ts` | `ToolDetail` *(type)* | One tool plus its current entry code, for the detail view and editing. |
| `shared/tool-types.ts` | `ToolRunResult` *(type)* | The bounded record of one run, whether it succeeded, failed or timed out. |
| `shared/tool-types.ts` | `ToolMatch` *(type)* | A ranked search hit with the fields that made it match. |
| `shared/tool-types.ts` | `ToolCheck` *(type)* | The reuse verdict for a proposed tool, with suggestions for the form. |
| `shared/tool-types.ts` | `SearchToolsInput` *(type)* | A discovery query with optional taxonomy filters. |
| `shared/tool-types.ts` | `CheckToolInput` *(type)* | A proposed tool's name and description, checked against the existing toolbox. |
| `shared/tool-types.ts` | `ToolReuseOverride` *(type)* | A deliberate decision to create a tool despite a close match. |
| `shared/tool-types.ts` | `CreateToolInput` *(type)* | A request to write a new tool at version 1. |
| `shared/tool-types.ts` | `UpdateToolInput` *(type)* | A change to an existing tool; omitted fields keep their current value. |
| `shared/tool-types.ts` | `RunToolInput` *(type)* | A run request with optional JSON input, working directory and timeout. |
| `shared/types.ts` | `ConnectionStatus` *(type)* | Lifecycle of the OpenCode connection shown in the UI. |
| `shared/types.ts` | `ServerStatus` *(type)* | Connection state plus the server identity when known. |
| `shared/types.ts` | `ModelOption` *(type)* | A model as offered by the picker. |
| `shared/types.ts` | `AgentOption` *(type)* | An agent as offered by the picker. |
| `shared/types.ts` | `AgentIconRef` *(type)* | A bundled role icon chosen for an agent avatar. |
| `shared/types.ts` | `ToolPermission` *(type)* | A permission for one tool capability. |
| `shared/types.ts` | `AgentProfile` *(type)* | What an agent is on top of its identity: a role, two model slots, and skills. |
| `shared/types.ts` | `AgentRole` *(type)* | A reusable agent role with default instructions and tool access. |
| `shared/types.ts` | `Bot` *(type)* | A persisted bot with its workspace location. |
| `shared/types.ts` | `SessionSummary` *(type)* | The session fields the sidebar and top bar need. |
| `shared/types.ts` | `TextPart` *(type)* | Assistant text, streaming or complete. |
| `shared/types.ts` | `ReasoningPart` *(type)* | Assistant reasoning, collapsed in the transcript. |
| `shared/types.ts` | `ToolStatus` *(type)* | The visible lifecycle of a tool call. |
| `shared/types.ts` | `ToolPart` *(type)* | One tool call in the transcript. |
| `shared/types.ts` | `ApprovalPart` *(type)* | One pending or answered permission request. |
| `shared/types.ts` | `Part` *(type)* | Any renderable piece of an assistant turn. |
| `shared/types.ts` | `ChatTurn` *(type)* | One user, assistant or compaction turn in a session. |
| `shared/types.ts` | `FileEntry` *(type)* | One entry in the workspace file pane. |
| `shared/types.ts` | `Bootstrap` *(type)* | The initial payload the renderer needs to start. |
| `shared/update.ts` | `resolveUpdateSettings` | Fill missing or invalid stored update settings from the defaults. |
| `shared/update.ts` | `applyUpdateSettingsPatch` | Merge a partial change onto current settings and validate the result. |
| `shared/update.ts` | `clampUpdatePercent` | Clamp a download percentage to a rounded 0-100 value, or null when it is unavailable. |
| `shared/update.ts` | `MIN_UPDATE_INTERVAL_MINUTES` | Smallest update-check interval allowed in settings. |
| `shared/update.ts` | `MAX_UPDATE_INTERVAL_MINUTES` | Largest update-check interval allowed in settings. |
| `shared/update.ts` | `DEFAULT_UPDATE_SETTINGS` | Default check cadence, channel and switch: on, every 30 minutes, stable. |
| `shared/update.ts` | `updateSettingsSchema` | Validate persisted and complete update settings. |
| `shared/update.ts` | `updateSettingsPatchSchema` | Validate a partial settings change from the renderer. |
| `shared/update.ts` | `UpdateChannel` *(type)* | Stable releases or opt-in beta releases. |
| `shared/update.ts` | `UpdatePreferenceField` *(type)* | One persisted automatic-update preference, used to track in-flight saves. |
| `shared/update.ts` | `UpdateSettings` *(type)* | Persisted automatic-update preferences. |
| `shared/update.ts` | `UpdateSettingsPatch` *(type)* | Inferred partial input for changing automatic-update settings. |
| `shared/update.ts` | `UpdateStatus` *(type)* | What the update service is doing right now. |
| `shared/update.ts` | `UpdateState` *(type)* | Snapshot pushed to the renderer for the toast and settings page. |
| `shared/workspace.ts` | `WorkspaceInfo` *(type)* | Where new workspaces are created, resolved for Settings and New session. |
| `shared/workspace.ts` | `FileReadResult` *(type)* | One workspace file's contents as the viewer receives them. |
| `shared/workspace.ts` | `FileInfo` *(type)* | Metadata about one workspace file, without its contents. |
| `shared/workspace.ts` | `WorkspaceFileRef` *(type)* | One workspace-relative path scoped to an agent or a chat. |

## Modules (432)

| File | Export | When to use |
|---|---|---|
| `main/a2ui/bridge.ts` | `A2uiBridge` | Exposes the A2UI tools to OpenCode so an agent can ask which widget fits, |
| `main/a2ui/guidance.ts` | `a2uiGuidance` | When to use: generated workspace instructions - a compact visual-first A2UI |
| `main/a2ui/guidance.ts` | `a2uiGuidanceBlock` | When to use: generated instructions and existing AGENTS.md files - the marked A2UI guidance block. |
| `main/a2ui/guidance.ts` | `upsertA2uiGuidance` | When to use: an existing workspace AGENTS.md - replace the marked A2UI |
| `main/bots/workspace.ts` | `buildAgentsDocument` | Compose the starter AGENTS.md, including standing instructions and the images folder. |
| `main/bots/workspace.ts` | `scaffoldWorkspace` | Create the files a new bot needs without overwriting user edits. |
| `main/bots/workspace.ts` | `upsertImagesRule` | Put the images rule into an AGENTS.md that already exists. |
| `main/bots/workspace.ts` | `writeAgentsDocument` | Rewrite AGENTS.md when the agent's role or skills change. |
| `main/browser/bridge.ts` | `BrowserBridge` | Exposes the embedded browser to OpenCode as `app_browser.*` tools, driving the |
| `main/browser/drive-input.ts` | `readDriveOptions` | When to use: browser_drive handler — validate goal, supplied values, budgets and flags. |
| `main/browser/drive-input.ts` | `DRIVE_INPUT` | When to use: browser_drive input schema. |
| `main/browser/electron-browser.ts` | `createBrowserService` | When to use: app startup — the one BrowserService wired to Electron's view |
| `main/browser/guidance.ts` | `browserGuidance` | When to use: generated workspace instructions - tell an agent which browser |
| `main/browser/guidance.ts` | `browserGuidanceBlock` | When to use: generated instructions and existing AGENTS.md files - the marked guidance block. |
| `main/browser/guidance.ts` | `upsertBrowserGuidance` | When to use: an existing bot AGENTS.md on startup - replace the marked browser |
| `main/browser/host-profile.ts` | `stealthHeaders` | When to use: any request the embedded browser makes — the UA and client hints that go with it. |
| `main/browser/host-profile.ts` | `applyStealthHeaders` | When to use: the browser session — install the host-profile request headers once. |
| `main/browser/host-profile.ts` | `applyHostProfile` | When to use: a WebContents that must present as the host browser — UA plus client hints. |
| `main/browser/host-profile.ts` | `detectHostBrowserProfile` | When to use: identify the host browser profile to present matching UA and client hints. |
| `main/browser/rendered-html.ts` | `renderedHtmlScript` | When to use: browser_snapshot(format="html") — a page-side script that bakes |
| `main/browser/screenshot-format.ts` | `encodeEconomyJpeg` | When to use: a Set-of-Marks screenshot asked for detail="economy" — resize the |
| `main/browser/tiers.ts` | `tiered` | When to use: attach a browser tool's tier so tools/list carries the preference order. |
| `main/browser/tiers.ts` | `TIER_PREFIX` | When to use: the description prefix for each Hypagon browser tool tier. |
| `main/browser/tool-names.ts` | `browserToolPath` | When to use: generated guidance — the Code Mode path for one embedded-browser tool. |
| `main/browser/tool-names.ts` | `BROWSER_TOOLSET` | When to use: BrowserBridge and generated guidance — the client-MCP server name |
| `main/chats/participants.ts` | `resolveParticipants` | Turn a requested roster into participants plus the files each one needs. |
| `main/chats/project-session.ts` | `projectTeams` | All teams attached to a project, skipping ones that no longer exist. |
| `main/chats/project-session.ts` | `resolveProjectPool` | Resolve the shared agent pool; legacy projects use their single roster. |
| `main/chats/project-session.ts` | `loadProjectPool` | Read bots and settings, then resolve a project's pool and teams. |
| `main/chats/project-session.ts` | `teamParticipants` | Limit the project pool to the members of one team. |
| `main/chats/project-session.ts` | `requireTeam` | Pick the requested team, or fail when none was chosen. |
| `main/chats/runner.ts` | `ChatRunner` | Open a chat: materialise its participants and start the coordinating session. |
| `main/chats/store.ts` | `ChatStore` | Persist chats, their participants, and their workspace paths. |
| `main/computer/contained.ts` | `insideRoot` | True when a real path stays inside its real root (or is the root itself). |
| `main/computer/workspace-provider.ts` | `WorkspaceProvider` | When to use: expose a bot or chat workspace to the explorer and viewer, |
| `main/context-menu.ts` | `installContextMenu` | The native right-click menu for text: copy a selection, and the usual edit |
| `main/credentials/safe-storage.ts` | `SafeStorageCipher` | When to use: production wiring of the credential store. This is the only |
| `main/decisions/errors.ts` | `DecisionCallError` | When to use: a request or transport failure that carries a typed decision |
| `main/git/status.ts` | `parseChanges` | Turn `git status --porcelain=v1` output into the change list the tree shows. |
| `main/harness/opencode-probe.ts` | `parseOpenCodeVersion` | Extract the first semantic version from OpenCode CLI version output. |
| `main/harness/opencode-probe.ts` | `probeOpenCodeVersion` | Probe the installed OpenCode CLI, distinguishing missing from probe failures. |
| `main/harness/opencode-probe.ts` | `fetchLatestOpenCodeVersion` | Read the latest published OpenCode version from the npm registry. |
| `main/harness/opencode-probe.ts` | `upgradeOpenCode` | Run the explicit `opencode upgrade` action on the user's machine. |
| `main/ipc/handlers/a2ui.ts` | `registerA2uiHandlers` | A2UI surface feed reads plus the structured action channel. |
| `main/ipc/handlers/app.ts` | `registerAppHandlers` | Register bootstrap and bot-creation handlers. |
| `main/ipc/handlers/browser.ts` | `registerBrowserHandlers` | Register the embedded browser's per-session state reads, navigation, commands, bounds, takeover and HIL replies. |
| `main/ipc/handlers/chats.ts` | `registerChatHandlers` | Register chat handlers. |
| `main/ipc/handlers/credentials.ts` | `registerCredentialHandlers` | Register OAuth credential reads, saves and removals. |
| `main/ipc/handlers/git.ts` | `registerGitHandlers` | Register the read-only git surface behind the Changes panel. |
| `main/ipc/handlers/harness.ts` | `registerHarnessHandlers` | Register harness status reads and the explicit refresh/upgrade actions. |
| `main/ipc/handlers/mcp.ts` | `registerMcpHandlers` | Register the read-only MCP server listing behind the MCP tool panel. |
| `main/ipc/handlers/permissions.ts` | `registerPermissionHandlers` | Register permission listing and approval handlers. |
| `main/ipc/handlers/projects.ts` | `registerProjectHandlers` | Register project list, create, update, and remove handlers. |
| `main/ipc/handlers/roles.ts` | `registerRoleHandlers` | Register role library reads and mutations. |
| `main/ipc/handlers/schedules.ts` | `registerScheduleHandlers` | Register schedule listing, editing, manual runs and cron previews. |
| `main/ipc/handlers/sessions.ts` | `registerSessionHandlers` | Register session lifecycle and prompt handlers. |
| `main/ipc/handlers/settings.ts` | `registerSettingsHandlers` | Register settings reads, module toggles, visibility, avatars, models, |
| `main/ipc/handlers/teams.ts` | `registerTeamHandlers` | Register team list, create, update, and delete handlers. |
| `main/ipc/handlers/terminal.ts` | `registerTerminalHandlers` | Register the PTY surface behind the terminal panel. |
| `main/ipc/handlers/tools.ts` | `registerToolHandlers` | Register Toolbox listing, detail, search, check, create, edit, archive/restore, run and proposals. |
| `main/ipc/handlers/updates.ts` | `registerUpdateHandlers` | Register update state reads and the restart/dismiss/check actions. |
| `main/ipc/handlers/workspace.ts` | `registerWorkspaceHandlers` | Register read-only workspace access plus the workspace-folder picker. |
| `main/ipc/require-bot.ts` | `requireBot` | Resolve a bot by id, throwing when the id is unknown. |
| `main/ipc/router.ts` | `registerIpc` | Register every IPC handler group against the main-process services. |
| `main/mcp/broker/proxy-key.ts` | `loadProxyKey` | The proxy's caller key, stable across runs. |
| `main/mcp/broker/token-cache.ts` | `TokenCache` | When to use: hold the access tokens the broker has minted, one per server, and |
| `main/mcp/discovery-service.ts` | `McpDiscovery` | When to use: the Settings tab asks which MCP servers OpenCode already has |
| `main/mcp/discovery.ts` | `parseOpenCodeServers` | Read OpenCode's installed servers from a config file's text, sorted by name. |
| `main/mcp/discovery.ts` | `discoverOpenCodeServers` | When to use: the Settings tab lists servers the user installed in OpenCode's |
| `main/mcp/materializer.ts` | `McpMaterializer` | When to use: after enabling, adding or applying an MCP server, or at startup, |
| `main/mcp/oauth.ts` | `credentialEnvFor` | The env names a static server reads: explicit names, else the credential's |
| `main/mcp/oauth.ts` | `oauthBlock` | The OpenCode `oauth` block for one server, or undefined to omit it. |
| `main/mcp/oauth.ts` | `envRequirements` | Static servers whose env vars the UI should report on. |
| `main/mcp/oauth.ts` | `presetEnvRequirements` | Requirements for a preset's servers, resolved before the preset is applied. |
| `main/mcp/oauth.ts` | `oauthServiceEnv` | Env vars to add to the service process: a stored credential fills only the |
| `main/mcp/registry.ts` | `McpRegistry` | When to use: enable, add or apply a preset for an app-owned MCP server, or |
| `main/opencode/normalize/content.ts` | `textFromContent` | Flatten OpenCode tool content into displayable text. |
| `main/opencode/normalize/content.ts` | `imagesFromContent` | The images a tool returned. OpenCode reports tool output as text parts and |
| `main/opencode/normalize/context-usage.ts` | `toContextUsage` | When to use: project the experimental context-usage payload into the shared |
| `main/opencode/normalize/event.ts` | `normalizeEvent` | Map one OpenCode event to one app event, or null when irrelevant. |
| `main/opencode/normalize/index.ts` | `normalizeEvent` | When to use: map raw OpenCode events into the app's normalized event union. |
| `main/opencode/normalize/index.ts` | `toDelivery` | When to use: convert raw inbox messages into delivered or pending chat messages. |
| `main/opencode/normalize/index.ts` | `toPendingMessage` | When to use: convert raw inbox messages into delivered or pending chat messages. |
| `main/opencode/normalize/index.ts` | `toAgentOption` | When to use: map raw sessions, models, agents, approvals and transcript messages for the UI. |
| `main/opencode/normalize/index.ts` | `toApprovalPart` | When to use: map raw sessions, models, agents, approvals and transcript messages for the UI. |
| `main/opencode/normalize/index.ts` | `toChatTurns` | When to use: map raw sessions, models, agents, approvals and transcript messages for the UI. |
| `main/opencode/normalize/index.ts` | `toModelOption` | When to use: map raw sessions, models, agents, approvals and transcript messages for the UI. |
| `main/opencode/normalize/index.ts` | `toSessionSummary` | When to use: map raw sessions, models, agents, approvals and transcript messages for the UI. |
| `main/opencode/normalize/session.ts` | `toSessionSummary` | Project an OpenCode session into the sidebar summary shape. |
| `main/opencode/normalize/session.ts` | `toModelOption` | Project an OpenCode model into the picker shape. |
| `main/opencode/normalize/session.ts` | `toAgentOption` | Project an OpenCode agent into the picker shape. |
| `main/opencode/normalize/session.ts` | `toApprovalPart` | Project a pending permission request into the approval card shape. |
| `main/opencode/normalize/session.ts` | `toChatTurns` | Project persisted OpenCode messages into renderable chat turns. |
| `main/opencode/normalize/tokens.ts` | `toTokenCounts` | When to use: flatten OpenCode's nested token counts into the shared shape. |
| `main/opencode/normalize/tokens.ts` | `toModelRef` | When to use: the model reference an OpenCode payload carries, when complete. |
| `main/opencode/supervisor.ts` | `OpenCodeSupervisor` | Own the event loop, reconnect with backoff, and broadcast status. |
| `main/projects/config.ts` | `teamInstruction` | The per-session instruction that scopes a project session to one team. |
| `main/projects/config.ts` | `rosterInstruction` | The per-session instruction for a project session with an edited roster. |
| `main/projects/config.ts` | `removeProjectConfig` | Remove the managed AGENTS.md block and managed agent files from a project. |
| `main/projects/config.ts` | `applyManagedBlock` | Replace the managed block, preserving anything the project already had. |
| `main/projects/config.ts` | `writeProjectConfig` | Write the project's AGENTS.md block and managed subagent files in place. |
| `main/projects/config.ts` | `writeManagedAgents` | Write the managed agent files for a roster without deleting anything: a project |
| `main/projects/handoff.ts` | `writeHandoffBrief` | Write HANDOFF.md into a project folder, touching nothing else. |
| `main/schedules/bridge.ts` | `ScheduleBridge` | Exposes the schedule proposal tool to OpenCode beside the Toolbox bridge, so an |
| `main/schedules/cron.ts` | `assertCron` | Refuse an invalid cron before it is saved. |
| `main/schedules/cron.ts` | `nextRunAfter` | The next occurrence strictly after `from`, or null when there is none. |
| `main/schedules/cron.ts` | `nextRunFromNow` | The next run from now, for form previews and list rows. |
| `main/schedules/estimate.ts` | `countRunsInMonth` | When to use: count how often a cron expression fires in the next 30 days. |
| `main/schedules/estimate.ts` | `modelCost` | When to use: price one run from its token counts and USD-per-million prices. |
| `main/schedules/estimate.ts` | `ScheduleEstimator` | When to use: project what a schedule will cost per run and per month before |
| `main/schedules/proposals-store.ts` | `ScheduleProposalStore` | The review queue for agent-authored schedules. It shares `schedules.db` |
| `main/schedules/report-sinks.ts` | `reportTarget` | The session a finished run reports to, or null when reporting is off or self. |
| `main/schedules/report-sinks.ts` | `reportSinks` | Store sinks for a report: append a notification, then record delivery. |
| `main/schedules/service.ts` | `SchedulerService` | The schedule CRUD surface. The run loop lives in `SchedulerTicker`; the |
| `main/schedules/session-policy.ts` | `startsFresh` | When to use: decide whether the next run should start a new session. A zero |
| `main/schedules/ticker.ts` | `SchedulerTicker` | The clock and run loop behind the scheduler: a light tick that starts due |
| `main/schedules/usage.ts` | `sumUsage` | Sum one run's assistant-turn usage. Cost stays null unless at least one turn |
| `main/screen/deterministic/builtin-checks.ts` | `BUILTIN_CHECKS` | When to use: the default checks the screen service runs; extend or replace via library config. |
| `main/screen/deterministic/detector.ts` | `DeterministicScreenDetector` | When to use: adapting a deterministic check library to the ScreenService detector contract. |
| `main/screen/deterministic/library.ts` | `createDeterministicLibrary` | When to use: building the deterministic check library from the built-ins |
| `main/screen/deterministic/prohibition.ts` | `isDirectlyProhibited` | When to use: asking whether a matched pattern is governed by a direct "do not / never" rule. |
| `main/screen/jev-questions.ts` | `SCREEN_OPERATOR_TASK` | When to use: the operator-facing task label sent in every Jev screen state. |
| `main/screen/jev-questions.ts` | `JEV_QUESTIONS` | When to use: the one batched Jev request used for every screened chunk. |
| `main/screen/preferences.ts` | `saveScreenSettings` | When to use: merging a validated screen settings patch into persisted |
| `main/sessions/fork-service.ts` | `ForkService` | Copy a session and own the link from the copy back to its source. A briefing |
| `main/sessions/forks.ts` | `SessionForkStore` | Persist the app-owned link from each fork back to its source. OpenCode answers |
| `main/settings.ts` | `SettingsService` | Persist per-user settings (module overrides, visibility, avatar packs, models). |
| `main/storage/json-store.ts` | `JsonStore` | Small atomic JSON persistence for bots and settings. |
| `main/storage/sqlite.ts` | `openDatabase` | Open a WAL SQLite database under a created folder, then apply the schema. |
| `main/teams/preset-settings.ts` | `setPresetTeamMode` | Choose whether a shipped team preset installs on first use or at startup. |
| `main/teams/preset-settings.ts` | `markPresetInstalled` | Record that a shipped preset was installed once; repeated calls are no-ops. |
| `main/terminal/activity.ts` | `broadcastTerminalActivity` | Tell every window that a shell produced output, so background tabs can mark it. |
| `main/terminal/io.ts` | `TerminalIO` | Input and resize calls from a screen; they never create or close tabs. |
| `main/terminal/preview.ts` | `previewTail` | The last `lines` visible lines of a shell's scrollback, for a strip preview. |
| `main/terminal/session.ts` | `TerminalSession` | One shell: its PTY, scrollback, and the screen currently receiving output. |
| `main/terminal/shell.ts` | `clamp` | Round and clamp a terminal dimension to the PTY's safe range. |
| `main/terminal/shell.ts` | `defaultShell` | PowerShell when it is installed, then the platform shell. |
| `main/terminal/shell.ts` | `shellTitle` | A short, readable tab name for the shell that was started. |
| `main/terminal/shell.ts` | `nextTitle` | The shell's name, numbered when that name is already on the strip. |
| `main/terminal/shell.ts` | `shellEnv` | The environment a shell should see, without Electron's own switches. |
| `main/terminal/shell.ts` | `appendBuffer` | Keep the tail of a session's output, cut at a line boundary where possible. |
| `main/terminal/tabs.ts` | `TerminalTabs` | One PTY per tab. Tabs belong to a workspace; the shell and its scrollback |
| `main/tools/bridge.ts` | `ToolboxBridge` | Exposes the Toolbox to OpenCode with one client-MCP registration per session |
| `main/tools/check.ts` | `checkTool` | Decide whether a proposed tool already exists: rank the offline lexical hits, |
| `main/tools/proposals.ts` | `ToolProposals` | The stored review queue for agent-authored tools. A proposal never creates or |
| `main/tools/runner.ts` | `ToolRunner` | Execute a stored tool with JSON on stdin and bounded output on stdout/stderr. |
| `main/tools/service.ts` | `ToolboxService` | The Toolbox facade used by IPC: it owns the tools root, the catalog mirror, |
| `main/tools/store.ts` | `ToolStore` | Persist tool manifests and their code under one root, with file-level versions. |
| `main/tools/taxonomy.ts` | `normaliseTag` | Normalise one tag so spelling variants resolve to the same concept. |
| `main/tools/taxonomy.ts` | `normaliseTags` | Normalise a tag list, dropping empties and duplicates while keeping order. |
| `main/tools/taxonomy.ts` | `searchTerms` | Split free text into comparable search terms: lowercase, split camelCase and |
| `main/tools/taxonomy.ts` | `SEED_CATEGORIES` | When to use: shared tool categories and category validation for tool discovery. |
| `main/tools/taxonomy.ts` | `isKnownCategory` | When to use: shared tool categories and category validation for tool discovery. |
| `main/updates/backend.ts` | `createElectronUpdateBackend` | When to use: the Electron update backend wired into UpdateService. Downloads |
| `main/updates/scheduler.ts` | `UpdateScheduler` | When to use: the single interval timer behind automatic update checks. A new |
| `main/updates/snapshot.ts` | `UpdateSnapshot` | When to use: the in-memory update snapshot owned by UpdateService. Keeps the |
| `main/workspace-protocol.ts` | `registerWorkspaceScheme` | Register the scheme before the app is ready so streams and fetch work. |
| `main/workspace-protocol.ts` | `registerWorkspaceProtocol` | Wire `agent-file://<bot\|chat>/<id>/<path>` to the matching workspace. |
| `main/workspaces/git.ts` | `initializeWorkspaceRepo` | Make a new workspace a Git worktree so OpenCode can snapshot and undo files. |
| `main/workspaces/git.ts` | `ensureWorkspaceRepo` | Bring a workspace created before the git requirement up to date. Existing |
| `main/workspaces/locations.ts` | `folderName` | Turn a display name into a safe single-folder name. |
| `main/workspaces/locations.ts` | `workspaceFolder` | A stable, readable folder for one workspace, suffixed to avoid collisions. |
| `main/workspaces/locations.ts` | `WorkspaceLocations` | Resolve the configured or default workspace root and its subfolders. |
| `main/workspaces/managed-block.ts` | `upsertManagedBlock` | When to use: keep an app-managed block in an existing markdown file current |
| `main/workspaces/plan-agent.ts` | `buildPlanAgent` | The managed Plan agent override, written into a workspace's agent folder. |
| `main/workspaces/plan-agent.ts` | `writePlanAgent` | Write the managed Plan agent into a workspace. A user-owned plan.md without |
| `main/workspaces/plan-agent.ts` | `AGENT_MANAGED` | Marker on agent files this app owns, so a user's own agent file is never replaced. |
| `main/workspaces/plan-agent.ts` | `PLAN_AGENT_PROMPT` | The team lead prompt for OpenCode's built-in Plan agent. OpenCode's Plan-mode |
| `renderer/src/components/activity/index.ts` | `ActivityList` | When to use: show the active session's tool calls in the activity tab. |
| `renderer/src/components/agents/index.ts` | `AgentManager` | When to use: manage the selected agent's profile and appearance. |
| `renderer/src/components/chat/a2ui/a2ui-match.ts` | `actionForTurn` | When to use: find the structured action record behind a user transcript turn, |
| `renderer/src/components/chat/a2ui/a2ui-match.ts` | `isA2uiActionMessage` | When to use: hide the raw queued follow-up row when it is the typed prompt of |
| `renderer/src/components/chat/a2ui/a2ui-match.ts` | `surfaceFingerprintSet` | When to use: index the feed's surfaces so inline tool extraction can skip duplicates. |
| `renderer/src/components/chat/a2ui/catalog-charts.tsx` | `chartComponents` | Chart entries of the app A2UI catalog, drawn with TanStack Charts. |
| `renderer/src/components/chat/a2ui/catalog-choice.tsx` | `choiceComponents` | Choice and toggle entries of the app A2UI catalog. |
| `renderer/src/components/chat/a2ui/catalog-containers.tsx` | `containerComponents` | Container entries of the app A2UI catalog, built on the app's Tabs and Dialog primitives. |
| `renderer/src/components/chat/a2ui/catalog-data.tsx` | `dataComponents` | Data-display entries of the app A2UI catalog. |
| `renderer/src/components/chat/a2ui/catalog-inputs.tsx` | `inputComponents` | Text, temporal and select entries of the app A2UI catalog, backed by the canonical SelectField. |
| `renderer/src/components/chat/a2ui/catalog-media.tsx` | `mediaComponents` | Media and selection entries of the app A2UI catalog. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `FIELD_LABEL_CLASS` | When to use: label text for an A2UI field wrapper. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `FIELD_HINT_CLASS` | When to use: hint text under an A2UI field. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `MUTED_LABEL_CLASS` | When to use: muted label text for stats and data headers. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `ROW_CENTER_CLASS` | When to use: a compact icon-and-label row inside an A2UI header. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `ROW_WRAP_CLASS` | When to use: a wrapping row of actions or labels that keeps a minimum width. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `GROW_STACK_CLASS` | When to use: a growing column that holds one option's copy. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `OPTION_TEXT_CLASS` | When to use: an inline label wrapper inside a radio option. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `OPTION_TITLE_CLASS` | When to use: bold title text on an option or checkbox row. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `ACTION_CARD_CLASS` | When to use: the transcript card for one structured A2UI action. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `ACTION_HEADER_CLASS` | When to use: the header row of one A2UI action card. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `ACTION_CONTEXT_CLASS` | When to use: the JSON context block inside an A2UI action card. |
| `renderer/src/components/chat/a2ui/catalog-styles.ts` | `STACK_CLASS` | When to use: shared vertical stack skeletons for A2UI containers and fields. |
| `renderer/src/components/chat/a2ui/catalog.ts` | `appCatalog` | When to use: resolve A2UI v1.0 messages an agent sends into the app's own |
| `renderer/src/components/chat/a2ui/index.ts` | `A2uiRenderer` | When to use: render generative A2UI surfaces and their actions. |
| `renderer/src/components/chat/a2ui/index.ts` | `A2uiRendererProps` | When to use: render generative A2UI surfaces and their actions. |
| `renderer/src/components/chat/a2ui/index.ts` | `A2uiToolView` | When to use: show an A2UI render or action result inside a tool trace. |
| `renderer/src/components/chat/a2ui/index.ts` | `useA2uiEnabled` | When to use: check whether the A2UI bridge is enabled for the current session. |
| `renderer/src/components/chat/a2ui/index.ts` | `appCatalog` | When to use: resolve the built-in A2UI component catalog for generated surfaces. |
| `renderer/src/components/chat/a2ui/index.ts` | `createA2uiActionQueue` | When to use: queue, format and submit A2UI actions from rendered surfaces. |
| `renderer/src/components/chat/a2ui/index.ts` | `formatA2uiAction` | When to use: queue, format and submit A2UI actions from rendered surfaces. |
| `renderer/src/components/chat/a2ui/index.ts` | `A2uiActionQueue` | When to use: queue, format and submit A2UI actions from rendered surfaces. |
| `renderer/src/components/chat/a2ui/index.ts` | `A2uiActionRequest` | When to use: queue, format and submit A2UI actions from rendered surfaces. |
| `renderer/src/components/chat/a2ui/index.ts` | `A2uiActionSender` | When to use: queue, format and submit A2UI actions from rendered surfaces. |
| `renderer/src/components/chat/a2ui/use-a2ui-enabled.ts` | `useA2uiEnabled` | When to use: decide whether transcript tool calls should render as live A2UI |
| `renderer/src/components/chat/agent-switch.ts` | `switchSessionAgent` | Switch one session's agent behind any queued switch or send, refusing while a |
| `renderer/src/components/chat/attachments.ts` | `encodeBase64` | Base64-encode bytes in chunks so a large file does not overflow the stack. |
| `renderer/src/components/chat/attachments.ts` | `attachmentFits` | Whether a picked file fits the server's inline size limit. |
| `renderer/src/components/chat/attachments.ts` | `readFileAttachment` | Read one browser file into an inline data URL attachment. |
| `renderer/src/components/chat/attachments.ts` | `toPromptFiles` | The prompt payload for the composer's attachments. |
| `renderer/src/components/chat/attachments.ts` | `MAX_ATTACHMENT_BYTES` | The server accepts files up to 20 MB; larger ones fail on send. |
| `renderer/src/components/chat/attachments.ts` | `MAX_ATTACHMENTS` | A prompt carries at most this many attached files. |
| `renderer/src/components/chat/delegation-anchor.ts` | `findDelegationTurn` | When to use: find the turn that spawned a child thread, to scroll a returning |
| `renderer/src/components/chat/index.ts` | `ChatPane` | When to use: host the chat transcript, approvals and composer for the active session. |
| `renderer/src/components/chat/index.ts` | `SessionConfigPanel` | When to use: change the active session's participants and models after it has started. |
| `renderer/src/components/chat/markdown-text.ts` | `markdownText` | The plain words a markdown node renders, with formatting dropped. |
| `renderer/src/components/chat/markdown-text.ts` | `isLabelText` | Whether a paragraph is a short standalone section label such as |
| `renderer/src/components/chat/markdown-text.ts` | `isQuestionText` | Whether a paragraph ends on a question, so the reply is asking the reader. |
| `renderer/src/components/chat/quote-passage.ts` | `quotePassage` | Put a passage in the composer's quote strip and focus the input. |
| `renderer/src/components/chat/roster-edits.ts` | `rosterOf` | The roster as the update request wants it: identity, no resolved details. |
| `renderer/src/components/chat/roster-edits.ts` | `withSpendMode` | The same roster with one participant's model slot switched. |
| `renderer/src/components/chat/roster-edits.ts` | `withModel` | The same roster with one participant's model chosen for this session. |
| `renderer/src/components/chat/roster-edits.ts` | `withoutParticipant` | The same roster without one participant. |
| `renderer/src/components/chat/safe-url.ts` | `safeUrl` | Keep a URL from a reply, or drop it. |
| `renderer/src/components/chat/send-queue.ts` | `reserveSwitch` | Claim a session's switch slot; false when another switch is already pending. |
| `renderer/src/components/chat/send-queue.ts` | `serialise` | Run work for one key at a time, in order. |
| `renderer/src/components/chat/send-queue.ts` | `sessionQueues` | The one queue table a session's agent switches and sends share. |
| `renderer/src/components/chat/send-queue.ts` | `sessionSwitches` | Sessions with an agent or team switch waiting in the queue. |
| `renderer/src/components/chat/team-switch.ts` | `sessionTeamOptions` | The teams and presets one session may switch to, revalidated from the latest stores. |
| `renderer/src/components/chat/team-switch.ts` | `installTeamPreset` | Install a shipped team preset and refresh the agent list it created. |
| `renderer/src/components/chat/team-switch.ts` | `switchSessionTeam` | Switch the session to a team and bring the app stores in step with it. |
| `renderer/src/components/chat/team-switch.ts` | `applyTeamChoice` | Install a preset when needed, then switch the session to its team. |
| `renderer/src/components/chat/tool-image-src.ts` | `toolImageSrc` | The URL one tool image renders from. |
| `renderer/src/components/common/color-value.ts` | `isHexColor` | True when the value is a six-digit `#rrggbb` hex colour. |
| `renderer/src/components/common/color-value.ts` | `normalizeHexColor` | Lowercase a valid hex colour; anything else, including legacy tokens, is not emitted. |
| `renderer/src/components/common/index.ts` | `ColorPicker` | When to use: pick a transparent, preset or custom colour swatch. |
| `renderer/src/components/common/index.ts` | `BackgroundSwatches` | When to use: choose transparent, preset or custom avatar backgrounds. |
| `renderer/src/components/common/index.ts` | `CreateDialog` | When to use: show the name-then-create dialog chrome for new items. |
| `renderer/src/components/common/index.ts` | `DiffView` | When to use: show a read-only unified diff with add and remove tinting. |
| `renderer/src/components/common/index.ts` | `SelectField` | When to use: choose one option from a labelled form select or combobox. |
| `renderer/src/components/common/index.ts` | `FieldLabel` | When to use: label a compact form control. |
| `renderer/src/components/common/index.ts` | `HintText` | When to use: show a small status or hint line inside a pane. |
| `renderer/src/components/common/index.ts` | `Grow` | When to use: fill leftover width, wrap long text or lay out rows, stacks, pages, titles and metadata. |
| `renderer/src/components/common/index.ts` | `MetaText` | When to use: fill leftover width, wrap long text or lay out rows, stacks, pages, titles and metadata. |
| `renderer/src/components/common/index.ts` | `PageColumn` | When to use: fill leftover width, wrap long text or lay out rows, stacks, pages, titles and metadata. |
| `renderer/src/components/common/index.ts` | `Row` | When to use: fill leftover width, wrap long text or lay out rows, stacks, pages, titles and metadata. |
| `renderer/src/components/common/index.ts` | `Stack` | When to use: fill leftover width, wrap long text or lay out rows, stacks, pages, titles and metadata. |
| `renderer/src/components/common/index.ts` | `Title` | When to use: fill leftover width, wrap long text or lay out rows, stacks, pages, titles and metadata. |
| `renderer/src/components/common/index.ts` | `WrapText` | When to use: fill leftover width, wrap long text or lay out rows, stacks, pages, titles and metadata. |
| `renderer/src/components/common/index.ts` | `PageHeader` | When to use: title a full-width view with optional description and trailing actions. |
| `renderer/src/components/common/index.ts` | `LabeledField` | When to use: stack a form control under its field label. |
| `renderer/src/components/common/index.ts` | `SearchField` | When to use: search or filter with a single-line input and clear action. |
| `renderer/src/components/common/index.ts` | `SelectionQuote` | When to use: quote selected text from the transcript or viewer into the composer. |
| `renderer/src/components/common/index.ts` | `ToggleSwitch` | When to use: turn a boolean setting on or off with an accessible switch. |
| `renderer/src/components/common/index.ts` | `useColourModeTick` | When to use: re-render when the app's light/dark class toggles so CSS token colours stay in step. |
| `renderer/src/components/common/use-colour-mode.ts` | `useColourModeTick` | Re-render when the app's colour mode class toggles on `<html>`, so colours |
| `renderer/src/components/explorer/index.ts` | `ExplorerView` | When to use: browse the active agent or chat workspace files. |
| `renderer/src/components/explorer/status-mark.ts` | `statusMark` | The short mark a changed file shows, shared by the tree and the Changed list. |
| `renderer/src/components/explorer/status-mark.ts` | `statusLabel` | The words that mark stands for, read out after the path. |
| `renderer/src/components/explorer/status-mark.ts` | `statusTone` | The mark's colour: additions green, deletions red, the rest neutral. |
| `renderer/src/components/explorer/use-file-diff.ts` | `useFileDiff` | The working-tree diff for one file, loaded only while the Diff view asks. |
| `renderer/src/components/explorer/use-file-info.ts` | `useFileInfo` | When to use: the viewer header needs a file's size without decoding it, |
| `renderer/src/components/projects/index.ts` | `ProjectsView` | When to use: list project folders, their sessions and management actions. |
| `renderer/src/components/projects/project-roster.ts` | `rosterSummary` | The roster line for a project: agents, teams, both, or nothing when it has none. |
| `renderer/src/components/schedules/index.ts` | `SchedulesManager` | When to use: show the full schedules page with its list, row actions and dialogs. |
| `renderer/src/components/schedules/index.ts` | `SchedulesView` | When to use: browse recurring agent prompts or tool runs and their status. |
| `renderer/src/components/schedules/schedule-format.ts` | `formatCost` | "$0.0042" below one cent, "$0.12" from there up, so small spend never reads as zero. |
| `renderer/src/components/schedules/schedule-format.ts` | `formatTokens` | "340", "1.2k", "45k", "2.3m" — compact token counts. |
| `renderer/src/components/schedules/schedule-presets.ts` | `DEFAULT_CRON` | The cron a fresh schedule starts from: every hour on the hour. |
| `renderer/src/components/schedules/schedule-time.ts` | `absoluteTime` | Absolute local time for tooltips. |
| `renderer/src/components/schedules/schedule-time.ts` | `scheduleStatusText` | One compact status line for a schedule, as text: run state over next run. |
| `renderer/src/components/schedules/schedule-time.ts` | `relativeTime` | When to use: format relative timestamps and keep them ticking in schedule views. |
| `renderer/src/components/schedules/schedule-time.ts` | `useNow` | When to use: format relative timestamps and keep them ticking in schedule views. |
| `renderer/src/components/settings/index.ts` | `SettingsPane` | When to use: open the settings surface for general, appearance, tools, agents and modules. |
| `renderer/src/components/settings/mcp-attempt-start.ts` | `startAttempt` | When to use: begin one sign-in attempt, bounded. A start that arrives after the |
| `renderer/src/components/settings/retry-focus.tsx` | `useRetryFocus` | Focus handoff for a Retry button that disappears while its load is pending. |
| `renderer/src/components/settings/role-icon.ts` | `roleIcon` | Resolve a role's icon role to the default pack asset and colour. |
| `renderer/src/components/settings/use-panel-flow.ts` | `usePanelFlow` | Track which item in a collection is open in a detail panel, and hand focus |
| `renderer/src/components/shell/index.ts` | `AppSidebar` | When to use: host the active view heading and its side panel. |
| `renderer/src/components/shell/index.ts` | `ChatWorkspace` | When to use: compose the chat column with the tools column and shared edge handle. |
| `renderer/src/components/shell/index.ts` | `ColumnHandle` | When to use: resize a column and show or hide it from its edge. |
| `renderer/src/components/shell/index.ts` | `SidebarColumnHandle` | When to use: resize the navigation column from its shared edge and filing tab. |
| `renderer/src/components/shell/index.ts` | `SidebarNav` | When to use: switch between views from the far-left navigation rail. |
| `renderer/src/components/shell/index.ts` | `TopBar` | When to use: show the session name, run controls and settings toggle for a column. |
| `renderer/src/components/shell/session-initials.ts` | `sessionInitials` | Up to two initials for a chip too narrow for a title: the first letter of the |
| `renderer/src/components/shell/use-new-conversation.ts` | `useNewConversation` | The conversation roster: pick one or many, and one of your agents hosts it. |
| `renderer/src/components/toolbox/index.ts` | `ToolboxManager` | When to use: open the toolbox management page or workspace for the active session. |
| `renderer/src/components/toolbox/index.ts` | `ToolboxWorkspace` | When to use: open the toolbox management page or workspace for the active session. |
| `renderer/src/components/toolbox/index.ts` | `ToolboxSettings` | When to use: configure toolbox preferences and proposals from settings. |
| `renderer/src/components/toolbox/index.ts` | `ToolboxView` | When to use: browse, inspect, create, run and archive local tools from the toolbox nav. |
| `renderer/src/components/toolbox/index.ts` | `ToolboxDialog` | When to use: create or edit one local tool in a dialog. |
| `renderer/src/components/toolbox/toolbox-proposal-format.ts` | `kindLabel` | "New tool" or "New version" in words, for a row chip or a detail heading. |
| `renderer/src/components/toolbox/toolbox-proposal-format.ts` | `verdictLabel` | The discovery verdict in words; the UI never relies on colour alone. |
| `renderer/src/components/toolbox/toolbox-proposal-format.ts` | `formatCodeSize` | A code size in bytes, or one decimal of KiB from 1024 up. |
| `renderer/src/components/tools/index.ts` | `ToolPanel` | When to use: render the resizable right-hand panel driven by enabled tool modules. |
| `renderer/src/components/tools/index.ts` | `TerminalPane` | When to use: open the terminal tool panel for the active agent. |
| `renderer/src/components/tools/index.ts` | `BrowserPane` | When to use: open the built-in browser with an address bar the agent can drive. |
| `renderer/src/components/tools/index.ts` | `McpPane` | When to use: list the workspace's MCP servers and their status. |
| `renderer/src/components/tools/terminal-drag.ts` | `readGroupDrag` | Read the group id from a chip drag. |
| `renderer/src/components/tools/terminal-drag.ts` | `readTabDrag` | Read the tab ids from a drag, falling back to the newline plain-text payload. |
| `renderer/src/components/tools/terminal-drag.ts` | `dragIDsFor` | The ids a tab drag carries: the whole selection when the tab is part of it. |
| `renderer/src/components/tools/terminal-drag.ts` | `TAB_DRAG_TYPE` | The MIME type carrying a terminal-tab drag between strip items. |
| `renderer/src/components/tools/terminal-drag.ts` | `GROUP_DRAG_TYPE` | The MIME type carrying a group-chip drag for strip reordering. |
| `renderer/src/components/tools/terminal-focus.ts` | `focusRing` | The strip's focus ring: a faint ink outline like the folder tabs. |
| `renderer/src/components/tools/terminal-focus.ts` | `insetRing` | Inside the scrolling strip an outward ring would be clipped. |
| `renderer/src/components/tools/terminal-group-colors.ts` | `groupColorValue` | Resolve a saved group colour to the CSS value behind `--group-color`. |
| `renderer/src/components/tools/terminal-group-colors.ts` | `groupColorStyle` | The tint style for a group's chip, its child tabs and its panes. |
| `renderer/src/components/tools/terminal-group-colors.ts` | `GROUP_TAB_TINT` | The pale tint behind a group's child tabs; active is stronger than idle. |
| `renderer/src/components/tools/terminal-group-colors.ts` | `GROUP_CHIP_TINT` | The collapsed chip's pale wash, so groups stay distinguishable at a glance. |
| `renderer/src/components/tools/terminal-group-colors.ts` | `GROUP_PANE_FRAME` | The pane frame in a group grid; the focused pane takes the brighter edge and glow. |
| `renderer/src/components/tools/terminal-group-colors.ts` | `GROUP_COLOR_DOT` | The chip's colour dot, showing the group colour without the tint. |
| `renderer/src/components/tools/terminal-group-moves.ts` | `moveTabsToGroup` | Add selected terminals to a group atomically, rejecting a move beyond the four-child limit. |
| `renderer/src/components/tools/terminal-group-moves.ts` | `groupSelection` | Gather selected tabs into a new group at the first selected tab's position. |
| `renderer/src/components/tools/terminal-group-moves.ts` | `createEmptyGroup` | Append an empty group, ready for tabs to be dropped into it. |
| `renderer/src/components/tools/terminal-group-moves.ts` | `detachTab` | Pull one terminal out of its group as a standalone tab after the chip. |
| `renderer/src/components/tools/terminal-group-moves.ts` | `detachTabs` | Pull several terminals out at once, keeping the order they had in the strip. |
| `renderer/src/components/tools/terminal-group-moves.ts` | `reorderStrip` | Move one top-level strip item next to another, keeping group and tab order. |
| `renderer/src/components/tools/terminal-group-moves.ts` | `reorderGroupTabs` | Move one child terminal inside its group, keeping the others in order. |
| `renderer/src/components/tools/terminal-group-moves.ts` | `moveBlockNextTo` | Move a block of top-level items next to another, keeping their own order. |
| `renderer/src/components/tools/terminal-group-moves.ts` | `moveTabsToItem` | Move child terminals next to a standalone tab, detaching them first. |
| `renderer/src/components/tools/use-pane-grid.ts` | `paneGridClass` | The grid template for 1–4 panes at a measured width. |
| `renderer/src/components/tools/use-pane-grid.ts` | `paneSpanClass` | The first pane of a wide three-pane layout owns both left rows. |
| `renderer/src/components/tools/use-pane-grid.ts` | `usePaneGrid` | Measure the pane container so the grid responds to the tools column, not the window. |
| `renderer/src/components/tools/use-tab-focus.ts` | `useTabFocus` | Keep the selected tab visible; only focus it when a close asked for focus. |
| `renderer/src/components/tools/use-terminal-commands.ts` | `useTabLifecycle` | Closing, renaming and colouring existing tabs and groups. |
| `renderer/src/components/tools/use-terminal-commands.ts` | `useGroupMoves` | Moving tabs between groups and reordering the strip. |
| `renderer/src/components/tools/use-terminal-path.ts` | `useTerminalPath` | Whether one terminal's bar shows its working directory, toggled per terminal. |
| `renderer/src/components/updates/index.ts` | `UpdateToast` | When to use: show automatic-update download progress and a restart action outside Settings. |
| `renderer/src/components/viewer/index.ts` | `ImageView` | When to use: show a workspace image with overlay and toolbar slots for annotation tools. |
| `renderer/src/components/viewer/index.ts` | `AudioView` | When to use: play a workspace video or audio file with optional overlay content. |
| `renderer/src/components/viewer/index.ts` | `VideoView` | When to use: play a workspace video or audio file with optional overlay content. |
| `renderer/src/components/viewer/index.ts` | `PdfView` | When to use: preview a workspace PDF with page navigation, zoom and fit width. |
| `renderer/src/components/viewer/index.ts` | `TableView` | When to use: show a parsed CSV or TSV as a scrollable table with a sticky header. |
| `renderer/src/hooks/use-active-session.ts` | `useActiveSession` | The session the app is currently showing, if any. |
| `renderer/src/hooks/use-active-session.ts` | `useActiveTurns` | The active session's chat turns, empty when nothing is open. |
| `renderer/src/hooks/use-active-session.ts` | `useActiveRun` | True while the active session's run is in flight. |
| `renderer/src/hooks/use-active-session.ts` | `useSessionAgents` | The active session's workspace agent catalogue, falling back when it is empty. |
| `renderer/src/hooks/use-active-session.ts` | `useCurrentSessionAgent` | The active session, its running flag, and the agent it is on. |
| `renderer/src/hooks/use-agent-roster.ts` | `useAgentRoster` | When to use: read the agent roster in a picker that needs the app agents, the |
| `renderer/src/hooks/use-inbox.ts` | `useInbox` | Poll how many messages a session has queued but not delivered yet. |
| `renderer/src/hooks/use-mounted-after.ts` | `useMountedAfter` | Report `true` only after the open transition has run for `delay` ms. |
| `renderer/src/hooks/use-workspace-target.ts` | `useWorkspaceTarget` | The workspace the active session runs in: its chat workspace when the session |
| `renderer/src/plugins/builtin.ts` | `corePlugin` | The modules compiled into this build, in nav order. |
| `renderer/src/plugins/index.ts` | `moduleRegistry` | When to use: register or resolve app plugin modules at startup. |
| `renderer/src/plugins/registry.ts` | `isModuleEnabled` | Resolve enablement: required wins, then user settings, build config, default. |
| `renderer/src/plugins/registry.ts` | `moduleRegistry` | The registry populated by the bundled plugins. |
| `renderer/src/plugins/registry.ts` | `ModuleRegistry` | Owns the bundled module definitions; one instance is populated at startup. |
| `renderer/src/stores/agent-actions.ts` | `forgetSessionAgents` | Drop a deleted session's pending catalogue refresh. |
| `renderer/src/stores/agent-actions.ts` | `createAgentActions` | The active session's agent switch, its remembered choice and its catalogue. |
| `renderer/src/stores/agent-settings-store.ts` | `useAgentSettingsStore` | Role library, avatar packs, and the global model defaults. |
| `renderer/src/stores/app-store.ts` | `useAppStore` | The renderer app store; select narrow slices from it. |
| `renderer/src/stores/chat-actions.ts` | `createChatActions` | Prompt sending plus the inbox of queued follow-ups. |
| `renderer/src/stores/chat-store.ts` | `useChatStore` | Chats with invited participants, keyed to their OpenCode sessions. |
| `renderer/src/stores/event-apply.ts` | `createApply` | When to use: fold one streamed app event into the renderer store. Turns, |
| `renderer/src/stores/project-store.ts` | `useProjectStore` | Projects: a folder plus the roster and brief that run inside it. |
| `renderer/src/stores/read-store.ts` | `useReadStore` | When each session was last opened and when its last run finished. |
| `renderer/src/stores/session-ancestors.ts` | `sessionAncestorIDs` | A session's ancestors, root first, stopping at an unknown parent or a repeat. |
| `renderer/src/stores/session-ancestors.ts` | `sessionDescendantIDs` | Every session below `rootID`, in the list's own order, root excluded. Depth is |
| `renderer/src/stores/settings-actions.ts` | `createSettingsActions` | Settings reads and writes shared by the app store. |
| `renderer/src/stores/team-store.ts` | `useTeamStore` | Reusable teams: a named roster plus the brief it works from. |
| `renderer/src/stores/tool-presence-store.ts` | `useToolPresenceStore` | How much the schedule entry points need from the toolbox: whether a tool |
| `renderer/src/stores/toolbox-store.ts` | `useToolboxStore` | The one piece of Toolbox state the sidebar and the page both need. Tool data |
| `renderer/src/stores/view-actions.ts` | `createViewActions` | Navigation, panel, selection and notice setters; no IO, no model turns. |
| `renderer/src/test/a2ui-surface.ts` | `testSurface` | When to use: build a minimal valid A2UI v1.0 message batch for a component |
| `shared/agent-config.ts` | `resolveInstructions` | A role's instructions, the agent's own sections, and each extra skill. |
| `shared/agent-config.ts` | `resolveTools` | The role's tool defaults with skill grants layered on top. |
| `shared/agent-config.ts` | `resolvePermissions` | The resolved tool policy as ordered OpenCode permission rules. |
| `shared/agent-config.ts` | `resolveModel` | When to use: pick the model for free or paid work - the agent's slot first, |
| `shared/agent-config.ts` | `resolveAgentSummary` | The role ids and skills an agent resolves to, for display. |
| `shared/agent-context.ts` | `withAgentContext` | Prefix a message with the agent that wrote the reply before it. |
| `shared/agent-context.ts` | `stripAgentContext` | The user's text without the marker, or the text unchanged when there is none. |
| `shared/browser-contracts.ts` | `browserSessionKeySchema` | Validate a session id carried by every session-scoped browser IPC call. |
| `shared/browser-contracts.ts` | `browserStateSchema` | Validate a state read for one session. |
| `shared/browser-contracts.ts` | `browserNavigateSchema` | Validate an address-bar submission before it reaches the browser service. |
| `shared/browser-contracts.ts` | `browserCommandSchema` | Validate one toolbar history command. |
| `shared/browser-contracts.ts` | `browserBoundsSchema` | Validate a viewport rect, or null when the native view must hide. |
| `shared/browser-contracts.ts` | `browserSetControlSchema` | Validate an explicit control handoff between the agent and the person. |
| `shared/browser-contracts.ts` | `browserReplyHumanSchema` | Validate the panel's Done or Cancel answer to the active human request. |
| `shared/browser-contracts.ts` | `browserSessionReplyHumanSchema` | Validate a panel reply together with the session whose desk receives it. |
| `shared/config.ts` | `appConfig` | Build-time configuration: user-facing labels and module defaults. |
| `shared/dev-roles.ts` | `buildDevRoles` | The development team's shipped roles, appended to the general role library. |
| `shared/links.ts` | `openExternalSchema` | Validate a web link before handing it to the operating system. |
| `shared/mcp-presets.ts` | `requirePreset` | Resolve one shipped preset by id; an unknown id is a caller error. |
| `shared/mcp-presets.ts` | `MCP_PRESETS` | Presets shipped with the build. Each entry is a real, usable group; leave a |
| `shared/proposal-contracts.ts` | `proposalStatusSchema` | Where a proposal stands after review. |
| `shared/proposal-contracts.ts` | `proposalIDField` | The id an agent or the review UI uses to address one proposal. |
| `shared/proposal-contracts.ts` | `listProposalsSchema` | The optional status filter for a proposal list. |
| `shared/proposal-contracts.ts` | `proposalIDSchema` | One proposal id carried by a detail request. |
| `shared/proposal-contracts.ts` | `decideProposalSchema` | An approve or reject decision on one pending proposal. |
| `shared/schedule-contracts.ts` | `scheduleCronSchema` | A five-field cron expression; the main scheduler validates it further. |
| `shared/schedule-contracts.ts` | `scheduleRunKindSchema` | Whether a schedule prompts an agent or executes a toolbox tool. |
| `shared/schedule-contracts.ts` | `createScheduleSchema` | Validate a new schedule before it reaches the registry. |
| `shared/schedule-contracts.ts` | `updateScheduleSchema` | Validate a schedule change; at least one field should differ. |
| `shared/schedule-contracts.ts` | `estimateScheduleSchema` | Validate a pre-save cost estimate for an unsaved schedule. |
| `shared/schedule-contracts.ts` | `scheduleIDSchema` | Validate a schedule identifier. |
| `shared/schedule-contracts.ts` | `removeScheduleSchema` | Validate deleting a schedule and whether its sessions go too. |
| `shared/schedule-contracts.ts` | `scheduleReadSchema` | Validate a request to mark a schedule's notifications read. |
| `shared/schedule-contracts.ts` | `scheduleNextSchema` | Validate a cron-preview request. |
| `shared/schedule-contracts.ts` | `scheduleProposalStatusSchema` | Where an agent's schedule request stands after review. |
| `shared/schedule-contracts.ts` | `proposeScheduleSchema` | Validate an agent's request to create a schedule before it is stored. |
| `shared/schedule-contracts.ts` | `repinScheduleProposalSchema` | Validate a request to move a pending tool proposal onto the current version. |
| `shared/schedule-contracts.ts` | `listScheduleProposalsSchema` | Validate a proposal list request; pending is the default. |
| `shared/schedule-contracts.ts` | `scheduleProposalIDSchema` | Validate a schedule proposal identifier. |
| `shared/schedule-contracts.ts` | `decideScheduleProposalSchema` | Validate a reviewer's approve or reject decision on one proposal. |
| `shared/team-merge.ts` | `teamMemberKey` | The roster key for a team member, matching how chat candidates are keyed. |
| `shared/team-merge.ts` | `teamMemberKeys` | Every member of the given teams as roster keys, de-duplicated. |
| `shared/team-merge.ts` | `combineTeamBriefs` | Combine several team briefs under their own headings, in the order applied. |
| `shared/terminal-contracts.ts` | `terminalTargetSchema` | Validate a terminal workspace query. |
| `shared/terminal-contracts.ts` | `terminalCreateSchema` | Validate creating a terminal tab in one workspace. |
| `shared/terminal-contracts.ts` | `terminalAttachSchema` | Validate attaching a screen to an existing tab. |
| `shared/terminal-contracts.ts` | `terminalIDSchema` | Validate a terminal-scoped input. |
| `shared/terminal-contracts.ts` | `terminalRenameSchema` | Validate a tab rename. |
| `shared/terminal-contracts.ts` | `terminalRestartSchema` | Validate restarting one shell on behalf of the current screen. |
| `shared/terminal-contracts.ts` | `terminalDetachSchema` | Validate detaching this screen without disturbing a newer one. |
| `shared/terminal-contracts.ts` | `terminalInputSchema` | Validate a keypress or paste; bounded so one message cannot flood the pty. |
| `shared/terminal-contracts.ts` | `terminalResizeSchema` | Validate a terminal resize. |
| `shared/tool-categories.ts` | `isKnownCategory` | Whether a category id is part of the seeded vocabulary. |
| `shared/tool-categories.ts` | `SEED_CATEGORIES` | The controlled category vocabulary the Toolbox seeds. |
| `shared/tool-contracts.ts` | `toolRuntimeSchema` | The two execution runtimes a tool manifest may declare. |
| `shared/tool-contracts.ts` | `toolInputsSchema` | Validate the JSON-schema object a tool uses to describe its inputs. |
| `shared/tool-contracts.ts` | `createToolInputSchema` | Validate a new tool request before the store writes any files. |
| `shared/tool-contracts.ts` | `updateToolInputSchema` | Validate a change to an existing tool; omitted fields keep their value. |
| `shared/tool-contracts.ts` | `runToolInputSchema` | Validate a run request; the runner clamps the timeout to its own range. |
| `shared/tool-contracts.ts` | `toolIDSchema` | Validate a tool identifier carried by archive, restore and detail requests. |
| `shared/tool-contracts.ts` | `listToolsSchema` | Validate the list filter that may include archived tools. |
| `shared/tool-contracts.ts` | `searchToolsInputSchema` | Validate a discovery query and its optional taxonomy filters. |
| `shared/tool-contracts.ts` | `checkToolInputSchema` | Validate a reuse check for a proposed tool's name and description. |
| `shared/tool-contracts.ts` | `toolProposalStatusSchema` | A stored proposal's review state. |
| `shared/tool-contracts.ts` | `proposeToolInputSchema` | Validate an agent's proposal; a version merges whatever fields it omits. |
| `shared/tool-contracts.ts` | `listToolProposalsSchema` | Validate the optional status filter for the proposal list. |
| `shared/tool-contracts.ts` | `toolProposalIDSchema` | Validate one proposal id carried by the detail request. |
| `shared/tool-contracts.ts` | `decideToolProposalSchema` | Validate an approve/reject decision on one pending proposal. |
| `shared/workspace-contracts.ts` | `workspaceListSchema` | Validate a workspace listing request for one agent or one chat. |
| `shared/workspace-contracts.ts` | `workspacePathSchema` | Validate an OS-action or metadata request for one workspace path. |

## Manual Notes

(Add notes here; they are preserved when the index is regenerated.)
