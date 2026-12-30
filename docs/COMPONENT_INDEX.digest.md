# Component Index — digest

<!-- generated: run `node scripts/anti-slop/generate-component-index.mjs` to regenerate -->

652 modules, 1960 exports under `src/`. Full "When to use" descriptions live in [docs/COMPONENT_INDEX.md](COMPONENT_INDEX.md) — grep it by concept before creating a component, hook, or utility (see `reuse-before-create`).

| Module | Exports |
|---|---|
| `main/a2ui/bridge-tools.ts` | 2: buildA2uiTools, A2uiSurfaceSink |
| `main/a2ui/bridge.ts` | 1: A2uiBridge |
| `main/a2ui/choose.ts` | 5: createA2uiChooser, A2uiChooseInput, A2uiChooseReason, A2uiChooseResult, A2uiChooser |
| `main/a2ui/guidance.ts` | 3: a2uiGuidance, a2uiGuidanceBlock, upsertA2uiGuidance |
| `main/a2ui/service.ts` | 3: A2uiService, A2uiPromptSender, A2uiNotifier |
| `main/background.ts` | 2: BackgroundService, BackgroundHooks |
| `main/bots/registry.ts` | 2: BotRegistry, BotPatch |
| `main/bots/workspace.ts` | 4: buildAgentsDocument, scaffoldWorkspace, upsertImagesRule, writeAgentsDocument |
| `main/bridges.ts` | 2: createMcpBridges, McpBridgeSet |
| `main/browser/bridge-tools.ts` | 3: buildBrowserTools, BrowserToolkit, BrowserToolkitResolver |
| `main/browser/bridge.ts` | 1: BrowserBridge |
| `main/browser/contracts.ts` | 2: BrowserContentsLike, BrowserViewHandle |
| `main/browser/drive-guard.ts` | 3: validateDriveAnswers, DriveGuardComponent, DriveGuard |
| `main/browser/drive-input.ts` | 2: readDriveOptions, DRIVE_INPUT |
| `main/browser/drive.ts` | 4: createDriveDecider, runDriveTask, createBrowserToolkit, DriveDecisionSource |
| `main/browser/electron-browser.ts` | 1: createBrowserService |
| `main/browser/guidance.ts` | 3: browserGuidance, browserGuidanceBlock, upsertBrowserGuidance |
| `main/browser/host-profile.ts` | 4: stealthHeaders, applyStealthHeaders, applyHostProfile, detectHostBrowserProfile |
| `main/browser/human.ts` | 3: BrowserHumanDesk, BrowserHumanAlert, BrowserHumanDeskOptions |
| `main/browser/kit.ts` | 3: createBrowserKit, BrowserKit, BrowserKitDeps |
| `main/browser/memory.ts` | 5: DEFAULT_BROWSER_MEMORY_POLICY, BrowserMemoryPolicy, BrowserActivity, BrowserMemoryTarget, BrowserMemoryOptions |
| `main/browser/rendered-html.ts` | 1: renderedHtmlScript |
| `main/browser/screen.ts` | 5: screenBrowserContent, screenText, withScreenReport, BrowserScreen, ScreenableBrowser |
| `main/browser/screenshot-format.ts` | 1: encodeEconomyJpeg |
| `main/browser/service.ts` | 3: BrowserService, BrowserServiceDeps, BrowserServiceHooks |
| `main/browser/session.ts` | 2: BrowserSession, BrowserSessionDeps |
| `main/browser/tiers.ts` | 2: tiered, TIER_PREFIX |
| `main/browser/tool-inputs.ts` | 20: readObserveOptions, readFindOptions, readActOptions, readScreenshotOptions, readSnapshotOptions, readPressKey, readEvaluateScript, readRequestHumanOptions, … (20) |
| `main/browser/tool-names.ts` | 2: browserToolPath, BROWSER_TOOLSET |
| `main/browser/tool-results.ts` | 8: trimText, observePayload, findPayload, markRows, marksText, snapshotPayload, evalPayload, BrowserMarkRow |
| `main/browser/wiring.ts` | 3: createBrowserWiring, withBrowserSessionTeardown, BrowserWiring |
| `main/chats/adopt.ts` | 2: adoptIntoEmptyProject, AdoptDeps |
| `main/chats/agent-names.ts` | 3: sessionAgentNames, applyAgentNames, AgentNameSources |
| `main/chats/convert.ts` | 2: convertSession, ConvertDeps |
| `main/chats/paid-fallback.ts` | 2: PaidFallback, PaidFallbackDeps |
| `main/chats/participants.ts` | 1: resolveParticipants |
| `main/chats/project-session.ts` | 5: projectTeams, resolveProjectPool, loadProjectPool, teamParticipants, requireTeam |
| `main/chats/registry.ts` | 6: chatHandle, buildChatDocument, buildParticipantAgent, ChatRegistry, RosterMeta, ResolvedParticipant |
| `main/chats/runner-setup.ts` | 2: createChatRunner, ChatRunnerDeps |
| `main/chats/runner.ts` | 1: ChatRunner |
| `main/chats/store.ts` | 1: ChatStore |
| `main/chats/switch-team.ts` | 2: switchTeam, SwitchTeamDeps |
| `main/composition.ts` | 2: createServices, Services |
| `main/computer/contained.ts` | 1: insideRoot |
| `main/computer/provider.ts` | 4: FileCapability, OsFileApi, ComputerCapabilities, ComputerProvider |
| `main/computer/workspace-provider.ts` | 1: WorkspaceProvider |
| `main/context-menu.ts` | 1: installContextMenu |
| `main/credentials/safe-storage.ts` | 1: SafeStorageCipher |
| `main/credentials/store.ts` | 2: CredentialStore, SecretCipher |
| `main/decisions/answers.ts` | 5: DecisionChoiceAnswer, DecisionPredicateAnswer, DecisionScoreAnswer, DecisionAnswer, DecisionUsage |
| `main/decisions/errors.ts` | 1: DecisionCallError |
| `main/decisions/guard.ts` | 3: gateDecision, runGuardedDecision, GuardDecisionDeps |
| `main/decisions/port.ts` | 3: DecisionTransportCall, DecisionTransportResult, DecisionTransport |
| `main/decisions/questions.ts` | 5: buildDecisionInput, toWireQuestions, normalizeDecisionAnswers, DecisionWireQuestion, NormalizedDecision |
| `main/decisions/service.ts` | 3: DEFAULT_DECISION_MODELS, DecisionService, DecisionServiceDeps |
| `main/decisions/types.ts` | 16: DecisionFailureCode, DecisionChoiceQuestion, DecisionPredicateQuestion, DecisionScoreQuestion, DecisionQuestion, DecisionQuestions, DecisionInput, DecisionError, … (16) |
| `main/git/status.ts` | 1: parseChanges |
| `main/ipc/handlers/a2ui.ts` | 1: registerA2uiHandlers |
| `main/ipc/handlers/app.ts` | 1: registerAppHandlers |
| `main/ipc/handlers/browser.ts` | 1: registerBrowserHandlers |
| `main/ipc/handlers/chats.ts` | 1: registerChatHandlers |
| `main/ipc/handlers/credentials.ts` | 1: registerCredentialHandlers |
| `main/ipc/handlers/git.ts` | 1: registerGitHandlers |
| `main/ipc/handlers/mcp.ts` | 1: registerMcpHandlers |
| `main/ipc/handlers/permissions.ts` | 1: registerPermissionHandlers |
| `main/ipc/handlers/projects.ts` | 1: registerProjectHandlers |
| `main/ipc/handlers/roles.ts` | 1: registerRoleHandlers |
| `main/ipc/handlers/schedules.ts` | 1: registerScheduleHandlers |
| `main/ipc/handlers/sessions.ts` | 1: registerSessionHandlers |
| `main/ipc/handlers/settings.ts` | 1: registerSettingsHandlers |
| `main/ipc/handlers/teams.ts` | 1: registerTeamHandlers |
| `main/ipc/handlers/terminal.ts` | 1: registerTerminalHandlers |
| `main/ipc/handlers/tools.ts` | 1: registerToolHandlers |
| `main/ipc/handlers/workspace.ts` | 1: registerWorkspaceHandlers |
| `main/ipc/require-bot.ts` | 1: requireBot |
| `main/ipc/router.ts` | 1: registerIpc |
| `main/mcp/bridge.ts` | 3: enabledMcpRows, McpBridge, McpLookupRow |
| `main/mcp/broker/broker.ts` | 3: McpBroker, BrokerServer, BrokerDeps |
| `main/mcp/broker/loopback.ts` | 4: openLoopback, createState, Loopback, LoopbackOptions |
| `main/mcp/broker/pkce.ts` | 12: createPkce, challengeOf, authorizeUrl, exchangeCode, refreshTokens, GOOGLE_OAUTH, TokenRequestError, BrokerTokens, … (12) |
| `main/mcp/broker/proxy-key.ts` | 1: loadProxyKey |
| `main/mcp/broker/proxy.ts` | 4: PROXY_KEY_HEADER, BrokerProxy, ProxyRoute, ProxyDeps |
| `main/mcp/broker/refresh-store.ts` | 2: RefreshTokenStore, RefreshCipher |
| `main/mcp/broker/service.ts` | 9: brokerRoutes, secretForClient, ensureTray, GOOGLE_PRESET_ID, GOOGLE_CREDENTIAL_ID, BROKER_PROXY_PORT, McpBrokerService, BrokerStatus, … (9) |
| `main/mcp/broker/token-cache.ts` | 1: TokenCache |
| `main/mcp/discovery-service.ts` | 1: McpDiscovery |
| `main/mcp/discovery.ts` | 2: parseOpenCodeServers, discoverOpenCodeServers |
| `main/mcp/materialize.ts` | 3: writeMcpConfig, BrokeredRoute, BrokeredResolve |
| `main/mcp/materializer.ts` | 1: McpMaterializer |
| `main/mcp/oauth.ts` | 5: credentialEnvFor, oauthBlock, envRequirements, presetEnvRequirements, oauthServiceEnv |
| `main/mcp/registry.ts` | 1: McpRegistry |
| `main/opencode/adapter/auth.ts` | 1: OpenCodeAuth |
| `main/opencode/adapter/catalog.ts` | 1: OpenCodeCatalog |
| `main/opencode/adapter/compact.ts` | 1: compactSession |
| `main/opencode/adapter/compaction-state.ts` | 1: compactionState |
| `main/opencode/adapter/connection.ts` | 2: OpenCodeConnection, Client |
| `main/opencode/adapter/context-usage.ts` | 1: contextUsage |
| `main/opencode/adapter/decisions.ts` | 1: OpenCodeDecisionTransport |
| `main/opencode/adapter/diff.ts` | 1: sessionDiff |
| `main/opencode/adapter/directory-bridge.ts` | 2: withMcpBridges, DirectoryBridge |
| `main/opencode/adapter/events.ts` | 1: OpenCodeEvents |
| `main/opencode/adapter/fork.ts` | 1: forkSession |
| `main/opencode/adapter/inbox.ts` | 5: inbox, inboxMessages, setInboxDelivery, compactionPending, clearInbox |
| `main/opencode/adapter/index.ts` | 3: createOpenCodeAdapters, createOpenCodeAdapter, OpenCodeAdapters |
| `main/opencode/adapter/instructions.ts` | 1: setInstruction |
| `main/opencode/adapter/mcp.ts` | 1: clientMcp |
| `main/opencode/adapter/move.ts` | 1: moveSession |
| `main/opencode/adapter/permissions.ts` | 1: OpenCodePermissions |
| `main/opencode/adapter/ready-socket.ts` | 3: readySocket, readyWhenListed, ReadySocket |
| `main/opencode/adapter/sessions.ts` | 3: sessionDirectory, sessionInfo, OpenCodeSessions |
| `main/opencode/adapter/wait.ts` | 1: waitSession |
| `main/opencode/normalize/content.ts` | 2: textFromContent, imagesFromContent |
| `main/opencode/normalize/context-usage.ts` | 1: toContextUsage |
| `main/opencode/normalize/event.ts` | 1: normalizeEvent |
| `main/opencode/normalize/inbox.ts` | 5: toDelivery, promptFileNames, pendingContent, toPendingMessage, PendingContent |
| `main/opencode/normalize/index.ts` | 8: normalizeEvent, toDelivery, toPendingMessage, toAgentOption, toApprovalPart, toChatTurns, toModelOption, toSessionSummary |
| `main/opencode/normalize/session.ts` | 5: toSessionSummary, toModelOption, toAgentOption, toApprovalPart, toChatTurns |
| `main/opencode/normalize/tokens.ts` | 2: toTokenCounts, toModelRef |
| `main/opencode/normalize/types.ts` | 9: RawEvent, RawSessionInfo, RawToolState, RawAssistantContent, RawTokenUsage, RawUserMessage, RawAssistantMessage, RawCompactionMessage, … (9) |
| `main/opencode/port.ts` | 5: CompactionState, ClientMcpHandle, CreateSessionRequest, SessionInfo, OpenCodePort |

… and 528 more module(s) — grep the full index.

> Capped at 120 modules so it can be loaded into every session; the full index is the source of truth.

> 33 user-facing surface(s) (+41 primitive(s)) are catalogued in [SURFACES.md](SURFACES.md) — one surface per capability; find one before adding one (`check-surfaces.mjs --find "<job>"`).
