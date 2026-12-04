/* dsh-safety-memory client half: follow a handoff to the Session it created.
 *
 * The host half creates the next Session in the source Session's Workspace and
 * then archives the old one. The shell clears its main selection when the
 * current Session is archived, so without this follow the user lands on the
 * cold-start "New Session" page with no Workspace selected, while the correct
 * next Session sits in the sidebar waiting to be picked.
 *
 * This face watches the Workspace snapshot only. It reacts to one narrow
 * pattern: a Session joined a Workspace and, within the follow window, another
 * Session of that same Workspace was archived. Nothing else moves the view, so
 * archiving an old Session that had no fresh sibling never steals focus.
 */
window.__ModuleLoader__.load({
  id: 'dsh-safety-memory',
  factory(require) {
    var module = { exports: {} }
    var exports = module.exports

    /** A handoff creates the next Session, then archives the source, within seconds. */
    const FOLLOW_WINDOW_MS = 120000

    function workspaceOf(items, sessionId) {
      return items.find(workspace => workspace.sessionIds.includes(sessionId))
    }

    /**
     * Pick the Session a just-archived Session was handed off to, if any.
     * @param previous - Workspace snapshot before the change.
     * @param snapshot - Workspace snapshot carrying the new archive entry.
     * @param added - Sessions observed joining a Workspace, with join time.
     * @param now - current wall clock in milliseconds.
     * @returns the newest eligible Session id in the archived Session's Workspace.
     */
    function pickFollowTarget(previous, snapshot, added, now) {
      const archivedBefore = new Set(previous === undefined ? [] : previous.archivedSessionIds)
      const archivedNow = new Set(snapshot.archivedSessionIds)
      const newlyArchived = snapshot.archivedSessionIds.filter(id => !archivedBefore.has(id))
      if (newlyArchived.length === 0) return undefined
      for (const archivedId of newlyArchived) {
        const workspace = workspaceOf(snapshot.items, archivedId)
          ?? (previous === undefined ? undefined : workspaceOf(previous.items, archivedId))
        if (workspace === undefined) continue
        let best
        for (const [sessionId, entry] of added) {
          if (sessionId === archivedId || archivedNow.has(sessionId)) continue
          if (entry.workspaceId !== workspace.workspaceId) continue
          if (now - entry.at > FOLLOW_WINDOW_MS) continue
          if (best === undefined || entry.at > best.at) best = { sessionId, at: entry.at }
        }
        if (best !== undefined) return best.sessionId
      }
      return undefined
    }

    /**
     * Record Workspace membership so only Sessions that joined after startup
     * can be followed; sessions already present at startup are seeded as old.
     */
    function syncMembership(added, snapshot, now, seed) {
      const present = new Set()
      for (const workspace of snapshot.items) {
        for (const sessionId of workspace.sessionIds) {
          present.add(sessionId)
          const entry = added.get(sessionId)
          if (entry === undefined) added.set(sessionId, { workspaceId: workspace.workspaceId, at: seed ? 0 : now })
          else entry.workspaceId = workspace.workspaceId
        }
      }
      for (const sessionId of [...added.keys()]) {
        if (!present.has(sessionId)) added.delete(sessionId)
      }
    }

    const inject = ['workspaces', 'uiWorkspace']

    function apply(ctx) {
      const workspaces = ctx.get('workspaces')
      const ui = ctx.get('uiWorkspace')
      if (workspaces === undefined || ui === undefined) return
      const source = workspaces.list
      const added = new Map()
      let previous = source.getSnapshot()
      syncMembership(added, previous, Date.now(), true)
      ctx.effect(() => source.subscribe(() => {
        const snapshot = source.getSnapshot()
        const now = Date.now()
        syncMembership(added, snapshot, now, false)
        const target = pickFollowTarget(previous, snapshot, added, now)
        previous = snapshot
        if (target === undefined) return
        try {
          ui.openSession(target)
        } catch (error) {
          console.warn('dsh-safety-memory: 交接后自动打开新会话失败：', error)
        }
      }), 'dsh-safety-memory: 交接后跟随到新会话')
    }

    exports.apply = apply
    exports.inject = inject
    exports.pickFollowTarget = pickFollowTarget
    return module.exports
  },
})
