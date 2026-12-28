import { useEffect, useState } from 'react'
import { label } from '../../../../shared/labels'
import { ChatPane, SessionConfigPanel } from '@/components/chat'
import { ToolPanel } from '@/components/tools'
import { TOOL_WIDTH_DEFAULT, TOOL_WIDTH_MAX, TOOL_WIDTH_MIN } from '@/lib/tool-width'
import { useAppStore } from '@/stores/app-store'
import { useLayoutStore } from '@/stores/layout-store'
import { ColumnHandle } from './column-handle'
import { AppNotice } from './app-notice'
import { SessionTabs } from './session-tabs'
import { TopBar } from './top-bar'
import { ContextDrawer } from '@/components/chat/context-drawer'
import { outstandingAdmission, type ContextAdmission } from '@/components/chat/context-format'

interface SessionContextState {
  open: boolean
  toggle: () => void
  changeOpen: (open: boolean) => void
  admission?: ContextAdmission
  changeAdmission: (value: ContextAdmission | undefined) => void
}

function WorkspaceToolsColumn({
  width,
  open
}: {
  width: number
  open: boolean
}): React.JSX.Element {
  // Keep the tools mounted at their full width while the outer column slides closed.
  return (
    <div
      id="tool-panel"
      data-slot="tool-panel"
      inert={!open}
      className="flex min-h-0 shrink-0 justify-end overflow-hidden transition-[width] duration-200 ease-linear"
      style={{ width: open ? width : 0 }}
    >
      <div className="h-full shrink-0" style={{ width }}>
        <ToolPanel />
      </div>
    </div>
  )
}

function useSessionContext(activeSessionID: string | null): SessionContextState {
  const [contextFor, setContextFor] = useState<string | null>(null)
  const [admission, setAdmission] = useState<{ sessionID: string; value?: ContextAdmission }>()
  const liveCompaction = useAppStore((state) =>
    activeSessionID ? state.compaction[activeSessionID] : undefined
  )
  const contextTurns = useAppStore((state) =>
    activeSessionID ? state.turns[activeSessionID] : undefined
  )
  if (
    admission &&
    (admission.sessionID !== activeSessionID ||
      (admission.value &&
        !outstandingAdmission(
          admission.value,
          liveCompaction,
          contextTurns?.map((turn) => turn.id) ?? []
        )))
  )
    setAdmission(undefined)
  if (contextFor !== null && contextFor !== activeSessionID) setContextFor(null)
  const contextOpen = contextFor !== null && contextFor === activeSessionID
  return {
    open: contextOpen,
    toggle: () => setContextFor(contextOpen ? null : activeSessionID),
    changeOpen: (open: boolean) => setContextFor(open ? activeSessionID : null),
    admission: admission?.sessionID === activeSessionID ? admission.value : undefined,
    changeAdmission: (value: ContextAdmission | undefined) => {
      if (activeSessionID) setAdmission({ sessionID: activeSessionID, value })
    }
  }
}

/** Chat column plus the tools column and their shared edge handle. */
export function ChatWorkspace(): React.JSX.Element {
  const toolWidth = useLayoutStore((state) => state.toolWidth)
  const toolOpen = useLayoutStore((state) => state.toolOpen)
  const setToolWidth = useLayoutStore((state) => state.setToolWidth)
  const setToolOpen = useLayoutStore((state) => state.setToolOpen)
  const setColumnResizing = useLayoutStore((state) => state.setColumnResizing)
  const activeSessionID = useAppStore((state) => state.activeSessionID)
  const context = useSessionContext(activeSessionID)
  const [configFor, setConfigFor] = useState<string | null>(null)
  if (configFor !== null && configFor !== activeSessionID) setConfigFor(null)
  const configOpen = configFor !== null

  useEffect(() => {
    if (!configOpen) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') setConfigFor(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [configOpen])

  return (
    <>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* The thread strip sits above the session title: its tabs describe
              where this conversation came from, before the title names it. */}
          <SessionTabs />
          <TopBar
            configOpen={configOpen}
            onToggleConfig={() => setConfigFor(configOpen ? null : activeSessionID)}
            contextOpen={context.open}
            onToggleContext={context.toggle}
            contextAdmission={context.admission}
          />
          <AppNotice />
          <SessionConfigPanel open={configOpen} />
          <ChatPane dimmed={configOpen} />
        </div>
        <WorkspaceToolsColumn width={toolWidth} open={toolOpen} />
      </div>
      {activeSessionID ? (
        <ContextDrawer
          key={activeSessionID}
          sessionID={activeSessionID}
          open={context.open}
          onOpenChange={context.changeOpen}
          onAdmissionChange={context.changeAdmission}
        />
      ) : null}
      <ColumnHandle
        side="left"
        width={toolWidth}
        min={TOOL_WIDTH_MIN}
        max={TOOL_WIDTH_MAX}
        collapsed={!toolOpen}
        controlsId="tool-panel"
        resizeLabel={label('tools.resize')}
        tabLabel={toolOpen ? label('tools.hide') : label('tools.show')}
        style={{ right: toolOpen ? toolWidth : 0 }}
        onResize={setToolWidth}
        onReset={() => setToolWidth(TOOL_WIDTH_DEFAULT)}
        onToggle={() => setToolOpen(!toolOpen)}
        onResizingChange={setColumnResizing}
      />
    </>
  )
}
