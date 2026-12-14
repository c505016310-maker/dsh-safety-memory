/* dsh-safety-memory client half: follow a handoff to the Session it created.
 *
 * The host half creates the next Session in the source Session's Workspace and
 * then archives the source. Archiving does NOT remove the Session from
 * `ctx.sessions.list` (that catalog keeps every row; the Workspace browser
 * filters the archive set), so a follow that watched the Session catalog never
 * fired in DSH 0.3 and the page fell back to the empty "no Workspace" view when
 * `uiWorkspace` cleared the archived current selection.
 *
 * This face watches the Workspace Controller snapshot instead (`ctx.workspaces.list`):
 * a handoff shows up as the currently viewed Session entering `archivedSessionIds`
 * while a Session created moments earlier sits in the same Workspace. Nothing
 * else moves the view.
 */
window.__ModuleLoader__.load({
  id: 'dsh-safety-memory',
  factory(require) {
    var module = { exports: {} }
    var exports = module.exports

    /** A handoff creates the next Session, then archives the source, within seconds. */
    const FOLLOW_WINDOW_MS = 120000

    /** Project the Session catalog snapshot into id -> SessionSummary rows. */
    function sessionRows(snapshot) {
      const rows = new Map()
      const byId = snapshot?.byId !== null && typeof snapshot?.byId === 'object' ? snapshot.byId : {}
      const ids = Array.isArray(snapshot?.ids) ? snapshot.ids : []
      for (const id of ids) {
        if (byId[id] !== null && typeof byId[id] === 'object') rows.set(id, byId[id])
      }
      for (const id of Object.keys(byId)) {
        if (!rows.has(id) && byId[id] !== null && typeof byId[id] === 'object') rows.set(id, byId[id])
      }
      return rows
    }

    /** The registry-global archive set as a Set. */
    function archivedOf(snapshot) {
      return new Set(Array.isArray(snapshot?.archivedSessionIds) ? snapshot.archivedSessionIds : [])
    }

    /**
     * Record when each listed Session was first observed. Sessions present at
     * startup are seeded with time 0 so only Sessions that join later can be
     * followed.
     */
    function syncFirstSeen(firstSeen, rows, now, seed) {
      for (const id of rows.keys()) {
        if (!firstSeen.has(id)) firstSeen.set(id, { at: seed ? 0 : now })
      }
    }

    /** Forget rows that left the catalog so the map cannot grow without bound. */
    function pruneFirstSeen(firstSeen, rows) {
      for (const id of [...firstSeen.keys()]) {
        if (!rows.has(id)) firstSeen.delete(id)
      }
    }

    /**
     * Pick the Session a just-archived Session was handed off to, if any.
     *
     * The successor must sit in the same Workspace (or, for a Workspace-less
     * source, the same working directory), joined within the follow window, and
     * not be a delegated Session.
     * @param workspaceSnapshot - `ctx.workspaces.list` snapshot.
     * @param rows - Session catalog rows (id -> summary).
     * @param sourceId - the Session that just entered the archive set.
     * @param firstSeen - id -> { at } join times.
     * @param now - current wall clock in milliseconds.
     * @returns the newest eligible successor Session id.
     */
    function pickFollowTarget(workspaceSnapshot, rows, sourceId, firstSeen, now) {
      const archived = archivedOf(workspaceSnapshot)
      const items = Array.isArray(workspaceSnapshot?.items) ? workspaceSnapshot.items : []
      const workspace = items.find(item => Array.isArray(item?.sessionIds) && item.sessionIds.includes(sourceId))
      const sourceRow = rows.get(sourceId)
      const sourceCwd = typeof sourceRow?.cwd === 'string' && sourceRow.cwd.length > 0 ? sourceRow.cwd : undefined
      const candidates = workspace !== undefined ? workspace.sessionIds : rows.keys()
      let best
      for (const candidateId of candidates) {
        if (candidateId === sourceId || archived.has(candidateId)) continue
        const candidate = rows.get(candidateId)
        // A delegated Session is never a handoff successor.
        if (candidate === undefined || candidate?.origin !== undefined) continue
        const cwd = typeof candidate?.cwd === 'string' && candidate.cwd.length > 0 ? candidate.cwd : undefined
        const sameDirectory = workspace !== undefined
          ? cwd !== undefined && cwd === (sourceCwd ?? workspace.path)
          : cwd !== undefined && sourceCwd !== undefined && cwd === sourceCwd
        if (!sameDirectory) continue
        const seen = firstSeen.get(candidateId)
        if (seen === undefined || seen.at === 0) continue
        if (now - seen.at > FOLLOW_WINDOW_MS) continue
        if (best === undefined || seen.at > best.at) best = { id: candidateId, at: seen.at }
      }
      return best === undefined ? undefined : best.id
    }

    const inject = ['sessions', 'workspaces', 'uiWorkspace']

    function apply(ctx) {
      const sessions = ctx.get('sessions')
      const workspaces = ctx.get('workspaces')
      const ui = ctx.get('uiWorkspace')
      if (sessions === undefined || workspaces === undefined || ui === undefined) return
      const sessionSource = sessions.list
      const workspaceSource = workspaces.list
      if (sessionSource === undefined || typeof sessionSource.getSnapshot !== 'function'
        || typeof sessionSource.subscribe !== 'function') return
      if (workspaceSource === undefined || typeof workspaceSource.getSnapshot !== 'function'
        || typeof workspaceSource.subscribe !== 'function') return
      const firstSeen = new Map()
      syncFirstSeen(firstSeen, sessionRows(sessionSource.getSnapshot()), Date.now(), true)
      let previousArchived = archivedOf(workspaceSource.getSnapshot())
      /** The Session the main view held most recently; only its archive is a handoff. */
      let lastMain
      /** Sources archived while their successor row was still on the wire. */
      const pending = new Map()

      const follow = () => {
        try {
          const rows = sessionRows(sessionSource.getSnapshot())
          const now = Date.now()
          syncFirstSeen(firstSeen, rows, now, false)
          pruneFirstSeen(firstSeen, rows)
          for (const [id, row] of rows) {
            if ((row?.retainedBy?.mainView ?? 0) > 0) lastMain = id
          }
          const workspaceSnapshot = workspaceSource.getSnapshot()
          const archived = archivedOf(workspaceSnapshot)
          for (const id of archived) {
            if (previousArchived.has(id)) continue
            // A manual archive from the sidebar must not steal the view.
            if (lastMain !== undefined && lastMain !== id) continue
            pending.set(id, now)
          }
          previousArchived = archived
          for (const [sourceId, archivedAt] of pending) {
            if (now - archivedAt > FOLLOW_WINDOW_MS) {
              pending.delete(sourceId)
              continue
            }
            const target = pickFollowTarget(workspaceSnapshot, rows, sourceId, firstSeen, now)
            if (target === undefined) continue
            pending.clear()
            ui.openSession(target)
            return
          }
        } catch (error) {
          console.warn('dsh-safety-memory: 交接后自动打开新会话失败：', error)
        }
      }

      ctx.effect(() => workspaceSource.subscribe(follow), 'dsh-safety-memory: 交接后跟随到新会话')
      // The Session catalog moves independently: a successor's row or the
      // main-view release can land before the Workspace snapshot, so both
      // sources drive the same follow.
      ctx.effect(() => sessionSource.subscribe(follow), 'dsh-safety-memory: 记录新会话出现时间')
    }

    exports.apply = apply
    exports.inject = inject
    exports.pickFollowTarget = pickFollowTarget
    return module.exports
  },
})
