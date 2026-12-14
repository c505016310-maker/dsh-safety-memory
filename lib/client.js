/* dsh-safety-memory client half: follow a handoff to the Session it created.
 *
 * The host half creates the next Session and then archives the source one. The
 * shell drops an archived Session from the visible list, so without this follow
 * the user lands on the cold-start "New Session" page while the correct next
 * Session sits in the sidebar waiting to be picked.
 *
 * DSH 0.3.0 removed the Client Workspace list snapshot (`ctx.workspaces.list`),
 * so this face watches the visible Session list instead (`ctx.sessions.list`)
 * and reacts to one narrow pattern: a Session that joined after startup, within
 * the follow window, appears in the same working directory as a Session that
 * just disappeared from the visible list (handoff creates the successor, then
 * archives the source). Nothing else moves the view.
 */
window.__ModuleLoader__.load({
  id: 'dsh-safety-memory',
  factory(require) {
    var module = { exports: {} }
    var exports = module.exports

    /** A handoff creates the next Session, then archives the source, within seconds. */
    const FOLLOW_WINDOW_MS = 120000

    /** Project the Session list snapshot into id -> summary rows. */
    function snapshotRows(snapshot) {
      const rows = new Map()
      const ids = Array.isArray(snapshot?.ids) ? snapshot.ids : []
      const byId = snapshot?.byId !== null && typeof snapshot?.byId === 'object' ? snapshot.byId : {}
      for (const id of ids) {
        const summary = byId[id]
        if (summary !== null && typeof summary === 'object') rows.set(id, summary)
      }
      return rows
    }

    /**
     * Pick the Session a just-disappeared Session was handed off to, if any.
     * @param previous - visible rows before the change (Map id -> SessionSummary).
     * @param current - visible rows after the change.
     * @param firstSeen - Sessions observed joining the visible list, with time.
     * @param now - current wall clock in milliseconds.
     * @returns the newest eligible successor Session id.
     */
    function pickFollowTarget(previous, current, firstSeen, now) {
      let best
      for (const [id, summary] of previous) {
        if (current.has(id)) continue
        const cwd = summary?.cwd
        if (typeof cwd !== 'string' || cwd.length === 0) continue
        for (const [candidateId, candidate] of current) {
          if (candidateId === id) continue
          // A delegated Session is never a handoff successor.
          if (candidate?.origin !== undefined) continue
          if (typeof candidate?.cwd !== 'string' || candidate.cwd !== cwd) continue
          const seen = firstSeen.get(candidateId)
          if (seen === undefined || seen.at === 0) continue
          if (now - seen.at > FOLLOW_WINDOW_MS) continue
          if (best === undefined || seen.at > best.at) best = { id: candidateId, at: seen.at }
        }
      }
      return best === undefined ? undefined : best.id
    }

    /**
     * Record when each visible Session was first observed. Sessions present at
     * startup are seeded with time 0 so only Sessions that join later can be
     * followed.
     */
    function syncFirstSeen(firstSeen, current, now, seed) {
      for (const id of current.keys()) {
        if (!firstSeen.has(id)) firstSeen.set(id, { at: seed ? 0 : now })
      }
      for (const id of [...firstSeen.keys()]) {
        if (!current.has(id)) firstSeen.delete(id)
      }
    }

    const inject = ['sessions', 'uiWorkspace']

    function apply(ctx) {
      const sessions = ctx.get('sessions')
      const ui = ctx.get('uiWorkspace')
      if (sessions === undefined || ui === undefined) return
      const source = sessions.list
      if (source === undefined || typeof source.getSnapshot !== 'function' || typeof source.subscribe !== 'function') return
      const firstSeen = new Map()
      let previous = snapshotRows(source.getSnapshot())
      syncFirstSeen(firstSeen, previous, Date.now(), true)
      ctx.effect(() => source.subscribe(() => {
        try {
          const current = snapshotRows(source.getSnapshot())
          const now = Date.now()
          syncFirstSeen(firstSeen, current, now, false)
          const target = pickFollowTarget(previous, current, firstSeen, now)
          previous = current
          if (target === undefined) return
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
