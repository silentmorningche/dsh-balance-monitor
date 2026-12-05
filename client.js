/* SPDX-License-Identifier: MIT */
/**
 * Client half of the balance monitor.
 *
 * The badge shows the account balance of the provider serving this session's
 * current model, so switching the model in the composer switches the amount
 * the badge shows. Only providers that actually produced a reading are shown:
 * a provider with no rule, no key, or a failed request is hidden rather than
 * listed as a row that explains itself. When nothing has a value, the badge
 * hides itself entirely.
 *
 * The plugin imports no Harness package. Readings arrive over the server the
 * GUI already runs, so the browser never holds an API key.
 */
window.__ModuleLoader__.load({
  id: 'dsh-balance-monitor',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    /** Dictionary namespaces are registered per locale, with English as the fallback. */
    const DICTIONARY = {
      en: {
        title: 'Account balances',
        loading: 'Loading…',
        refresh: 'Refresh',
        refreshed: 'Updated {time}',
        ready: '{amount} {unit}',
        current: 'In use',
        noReading: 'No balance',
        noRule: 'No balance rule for this provider',
        unavailable: 'Balance readings are unreachable',
        stale: 'stale',
        diagnose: 'Diagnose',
        probing: 'Probing…',
        noPath: 'No usable path',
        noKey: 'No key',
        noEndpoint: 'No endpoint',
        hintAdminKey: 'Needs an administrator key',
        hintNoPlanUser: 'No plan account for this key',
        hintBadKey: 'Key rejected',
        hintRejected: 'Request rejected',
      },
      zh: {
        title: '账户余额',
        loading: '读取中…',
        refresh: '刷新',
        refreshed: '更新于 {time}',
        ready: '{amount} {unit}',
        current: '当前',
        noReading: '无余额数据',
        noRule: '该提供方没有余额规则',
        unavailable: '无法读取余额数据',
        stale: '过期',
        diagnose: '诊断',
        probing: '探测中…',
        noPath: '无可用路径',
        noKey: '无密钥',
        noEndpoint: '无端点',
        hintAdminKey: '需要管理员密钥',
        hintNoPlanUser: '该 Key 无对应套餐账号',
        hintBadKey: 'Key 被拒绝',
        hintRejected: '请求被拒绝',
      },
    }

    /** Cause codes the Host detects, mapped to their localized sentence. */
    const HINT_LABEL = {
      'admin-key': 'hintAdminKey',
      'no-plan-user': 'hintNoPlanUser',
      'bad-key': 'hintBadKey',
      rejected: 'hintRejected',
    }

    /** The bare host of a console URL — the hover hint, with no extra copy. */
    function hostOf(url) {
      try {
        return new URL(url).host
      } catch {
        return url
      }
    }

    /** Format an amount with thousands separators and at most two decimals. */
    function formatAmount(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      return value.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    }

    /** Format a wall-clock timestamp as a local time of day, to the second. */
    function formatTime(value) {
      if (typeof value !== 'number' || value <= 0) return ''
      try {
        return new Date(value).toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      } catch {
        return ''
      }
    }

    /**
     * Read the readings the Host computed.
     *
     * @param {boolean} refresh - Whether to ask the Host for a fresh reading.
     * @returns the snapshot, or undefined when it could not be read.
     */
    async function readSnapshot(refresh) {
      const url = refresh ? '/dsh-balance-monitor/balance?refresh=1' : '/dsh-balance-monitor/balance'
      try {
        const response = await fetch(url, { credentials: 'same-origin' })
        if (!response.ok) return undefined
        return await response.json()
      } catch {
        return undefined
      }
    }

    /**
     * Track the model this session currently uses.
     *
     * The model-selection surface owns one per-session directory holding the
     * durable selection projection. Reading it here is what makes the badge
     * follow a model switch: the store notifies on every change.
     *
     * @param {object} ctx - The client context.
     * @param {string} sessionId - The session whose header holds the badge.
     * @returns the current selection `{ provider, model }`, or null.
     */
    function useCurrentSelection(ctx, sessionId) {
      const [selection, setSelection] = useState(null)
      useEffect(() => {
        if (sessionId === undefined || sessionId === null) {
          setSelection(null)
          return undefined
        }
        let resolver
        try {
          resolver = typeof ctx.get === 'function' ? ctx.get('modelDirectories') : undefined
        } catch {
          resolver = undefined
        }
        if (resolver === undefined || typeof resolver.directoryFor !== 'function') {
          setSelection(null)
          return undefined
        }
        let directory
        try {
          directory = resolver.directoryFor(sessionId)
        } catch {
          setSelection(null)
          return undefined
        }
        const store = directory?.store
        if (store === undefined || typeof store.getSnapshot !== 'function') {
          setSelection(null)
          return undefined
        }
        const read = () => {
          try {
            const state = store.getSnapshot()
            setSelection(state?.current ?? null)
          } catch {
            setSelection(null)
          }
        }
        read()
        let off
        try {
          off = typeof store.subscribe === 'function' ? store.subscribe(read) : undefined
        } catch {
          off = undefined
        }
        return () => {
          try {
            off?.()
          } catch {
            // A disposed store has nothing left to unsubscribe.
          }
        }
      }, [ctx, sessionId])
      return selection
    }

    /**
     * The badge and its popover.
     *
     * @param props - Slot props: the locale function, the client context, and the session id.
     * @returns the rendered badge, or null when no provider has a reading.
     */
    function BalanceBadge(props) {
      const t = props.t
      const [snapshot, setSnapshot] = useState(undefined)
      const [failed, setFailed] = useState(false)
      const [open, setOpen] = useState(false)
      const containerRef = useRef(null)
      const [busy, setBusy] = useState(false)
      const selection = useCurrentSelection(props.ctx, props.sessionId)

      // An open panel closes on a click anywhere outside it and on Escape, the
      // same way the host's own popovers behave. The listeners exist only while
      // the panel is open, and they are removed with the component.
      useEffect(() => {
        if (!open) return undefined
        const onPointerDown = event => {
          const node = containerRef.current
          if (node !== null && event.target instanceof Node && node.contains(event.target)) return
          setOpen(false)
        }
        const onKeyDown = event => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('mousedown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('mousedown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])

      const load = useCallback(async () => {
        const next = await readSnapshot(false)
        if (next !== undefined) {
          setSnapshot(next)
          setFailed(false)
        } else {
          setFailed(true)
        }
      }, [])

      useEffect(() => {
        void load()
        // The Host refreshes when a conversation turn ends, so a short poll is
        // enough to pick that up while staying idle otherwise.
        const timer = setInterval(() => { void load() }, 15_000)
        return () => clearInterval(timer)
      }, [load])

      const refresh = useCallback(async () => {
        setBusy(true)
        try {
          const next = await readSnapshot(true)
          if (next !== undefined) {
            setSnapshot(next)
            setFailed(false)
          } else {
            setFailed(true)
          }
        } finally {
          setBusy(false)
        }
      }, [])

      // Only a provider that produced a number is shown. Everything else — no
      // rule, no key, a failed request, a route that is not in use — is hidden.
      const ready = useMemo(
        () => (snapshot?.entries ?? []).filter(entry => entry.status === 'ready' && typeof entry.amount === 'number'),
        [snapshot],
      )

      // The provider serving the session's current model leads the panel and
      // supplies the badge amount.
      const focus = useMemo(() => {
        const provider = selection?.provider
        if (typeof provider !== 'string') return undefined
        return ready.find(entry => entry.provider === provider)
      }, [ready, selection])

      // Every provider the user configured is listed, plus any other route that
      // produced a reading. A configured provider without a number still shows
      // up with a dash, so adding an API is visible immediately.
      const shown = useMemo(() => {
        const list = (snapshot?.entries ?? [])
          .filter(entry => entry.status === 'ready' || entry.configured === true)
        if (focus === undefined) return list
        return [focus, ...list.filter(entry => entry.provider !== focus.provider)]
      }, [snapshot, focus])

      const [probe, setProbe] = useState(undefined)
      const [probing, setProbing] = useState(false)

      // Diagnose asks the Host to try the candidate balance paths with the
      // stored key and report statuses only, which is the only way to tell a
      // wrong path from a rejected key on an authenticate-first gateway.
      const diagnose = useCallback(async () => {
        setProbing(true)
        try {
          const provider = selection?.provider
          const query = typeof provider === 'string' && focus === undefined
            ? `?provider=${encodeURIComponent(provider)}`
            : ''
          const response = await fetch(`/dsh-balance-monitor/probe${query}`, { credentials: 'same-origin' })
          if (!response.ok) {
            setProbe([])
            return
          }
          const body = await response.json()
          setProbe(Array.isArray(body?.results) ? body.results : [])
        } catch {
          setProbe([])
        } finally {
          setProbing(false)
        }
      }, [focus, selection])

      const amountLabel = useCallback(
        entry => t('ready', { amount: formatAmount(entry.amount), unit: entry.unit ?? '' }),
        [t],
      )

      const style = useMemo(() => ({
        container: {
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '4px 10px',
          borderRadius: '999px',
          border: '1px solid var(--dsw-alias-border, rgba(127, 127, 127, 0.3))',
          background: 'var(--dsw-alias-surface, transparent)',
          color: 'var(--dsw-alias-text, inherit)',
          fontSize: '12px',
          lineHeight: '1.4',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        },
        dot: {
          width: '7px',
          height: '7px',
          borderRadius: '50%',
          background: focus !== undefined
            ? (focus.stale === true
                ? 'var(--dsw-alias-warning, #f59f00)'
                : 'var(--dsw-alias-success, #2f9e44)')
            : 'var(--dsw-alias-text-muted, rgba(127, 127, 127, 0.6))',
          flex: '0 0 auto',
        },
        panel: {
          position: 'absolute',
          top: 'calc(100% + 6px)',
          right: '0',
          zIndex: 40,
          minWidth: '240px',
          maxWidth: '360px',
          padding: '10px 12px',
          borderRadius: '10px',
          border: '1px solid var(--dsw-alias-border, rgba(127, 127, 127, 0.3))',
          background: 'var(--dsw-alias-surface-raised, #fff)',
          color: 'var(--dsw-alias-text, inherit)',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.14)',
          fontSize: '12px',
        },
        row: {
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: '12px',
          padding: '4px 0',
        },
        name: { fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: '6px' },
        nameOpen: {
          fontWeight: 500,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          cursor: 'pointer',
        },
        linkButton: {
          border: 'none',
          background: 'transparent',
          color: 'inherit',
          opacity: 0.55,
          cursor: 'pointer',
          fontSize: '11px',
          lineHeight: '1',
          padding: '0 2px',
        },
        value: { fontVariantNumeric: 'tabular-nums' },
        muted: { opacity: 0.65 },
        badgeTag: {
          fontSize: '10px',
          padding: '0 5px',
          borderRadius: '999px',
          border: '1px solid var(--dsw-alias-border, rgba(127, 127, 127, 0.35))',
          opacity: 0.75,
        },
        header: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          marginBottom: '6px',
          paddingBottom: '6px',
          borderBottom: '1px solid var(--dsw-alias-border, rgba(127, 127, 127, 0.25))',
        },
        button: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          border: '1px solid var(--dsw-alias-border, rgba(127, 127, 127, 0.3))',
          background: 'transparent',
          color: 'inherit',
          borderRadius: '6px',
          padding: '2px 8px',
          fontSize: '11px',
          cursor: busy ? 'progress' : 'pointer',
          pointerEvents: busy ? 'none' : 'auto',
        },
        // A ring with one transparent edge; the stylesheet below spins it.
        spinner: {
          width: '9px',
          height: '9px',
          borderRadius: '50%',
          border: '2px solid currentColor',
          borderTopColor: 'transparent',
          opacity: 0.8,
          flex: '0 0 auto',
        },
        probe: {
          marginTop: '6px',
          paddingTop: '6px',
          borderTop: '1px dashed var(--dsw-alias-border, rgba(127, 127, 127, 0.3))',
        },
        probeName: { fontWeight: 500, marginBottom: '2px' },
        chipRow: { display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '4px' },
        chip: {
          fontSize: '10px',
          padding: '0 5px',
          borderRadius: '4px',
          border: '1px solid var(--dsw-alias-border, rgba(127, 127, 127, 0.35))',
          opacity: 0.85,
        },
        chipOk: {
          fontSize: '10px',
          padding: '0 5px',
          borderRadius: '4px',
          border: '1px solid var(--dsw-alias-success, #2f9e44)',
          color: 'var(--dsw-alias-success, #2f9e44)',
        },
        snippet: {
          fontSize: '10px',
          opacity: 0.6,
          wordBreak: 'break-all',
          marginTop: '2px',
          fontFamily: 'ui-monospace, monospace',
        },
        hint: {
          fontSize: '10px',
          marginTop: '2px',
          color: 'var(--dsw-alias-warning, #f59f00)',
        },
        headerButtons: { display: 'inline-flex', gap: '6px' },
      }), [busy, focus])

      // Component-local animation: rendered as an element, so unmounting the
      // badge removes the rule with it.
      const spinnerStyle = 'dsw-balance-spinner'
      const styleSheet = h('style', null,
        '@keyframes dsw-balance-spin{to{transform:rotate(360deg)}}'
        + `.${spinnerStyle}{animation:dsw-balance-spin 700ms linear infinite}`)

      // A diagnostic row is only worth showing when it tells the user something
      // to act on: a provider that already has a balance row is fine, and a
      // provider with no key or endpoint cannot be diagnosed at all.
      const visibleProbe = useMemo(() => {
        if (probe === undefined) return undefined
        const answered = new Set(ready.map(entry => entry.provider))
        return probe.filter(result =>
          result.error !== 'no-key'
          && result.error !== 'no-endpoint'
          && !answered.has(result.provider))
      }, [probe, ready])
      // Nothing configured and nothing read: no badge at all.
      if (snapshot !== undefined && shown.length === 0) return null

      // The badge follows the session's model strictly. When the model's own
      // provider has no reading, a placeholder is shown rather than another
      // provider's amount, which would be the wrong number for the model in
      // use. Only an unknown selection (no model-selection service) falls back
      // to the first provider that answered.
      const lead = focus ?? (selection?.provider === undefined ? ready[0] : undefined)
      const summary = snapshot === undefined
        ? (failed ? '-' : t('loading'))
        : lead !== undefined
          ? amountLabel(lead)
          : '-'

      /** Open a provider's console page on a double-click of its name. */
      const openPlatform = useCallback(url => {
        if (typeof url !== 'string' || url === '') return
        try {
          window.open(url, '_blank', 'noopener,noreferrer')
        } catch {
          // A blocked popup leaves the panel as it is.
        }
      }, [])

      /**
       * Render one diagnostic result per provider.
       *
       * A working path is shown green with its status; when every path is
       * refused, the distinct statuses are shown so an authenticate-first
       * gateway (401 on everything) is distinguishable from a missing route.
       *
       * @param results - The Host's diagnostic answers.
       * @returns the rendered rows.
       */
      function probeRows(results) {
        return results.map(result => {
          let body
          if (result.error === 'no-key') {
            body = h('div', { style: style.muted }, t('noKey'))
          } else if (result.error === 'no-endpoint') {
            body = h('div', { style: style.muted }, t('noEndpoint'))
          } else {
            const working = result.attempts.filter(attempt => attempt.status === 200)
            const codes = [...new Set(result.attempts.map(attempt => attempt.status))].join('/') || '—'
            const hint = result.hint === undefined
              ? null
              : h('div', { style: style.hint }, t(HINT_LABEL[result.hint] ?? 'hintRejected'))
            body = working.length > 0
              ? h('div', null,
                  h('div', { style: style.chipRow }, working.map(attempt => h('span', {
                    key: attempt.path,
                    style: style.chipOk,
                    title: attempt.snippet ?? undefined,
                  }, `${attempt.status} ${attempt.path}`))),
                  working[0]?.snippet
                    ? h('div', { style: style.snippet }, working[0].snippet)
                    : null,
                  hint)
              : h('div', null,
                  h('div', { style: style.chipRow },
                    h('span', { key: 'none', style: style.chip }, `${t('noPath')} · ${codes}`)),
                  hint)
          }
          return h('div', { key: result.provider },
            h('div', { style: style.probeName }, result.displayName ?? result.provider),
            body)
        })
      }

      return h('div', {
        ref: containerRef,
        style: style.container,
        onClick: () => setOpen(value => !value),
        title: snapshot === undefined
          ? (failed ? t('unavailable') : t('title'))
          : lead !== undefined
            ? `${lead.displayName} · ${summary}${lead.stale === true ? ` · ${t('stale')}` : ''}${lead.error ? ` · ${lead.error}` : ''}`
            : `${selection?.provider ?? t('title')} · ${t('noReading')}`,
      },
        h('span', { style: style.dot, 'aria-hidden': true }),
        h('span', null, summary),
        open
          ? h('div', { style: style.panel, role: 'dialog', 'aria-label': t('title'), onClick: event => event.stopPropagation() },
              styleSheet,
              h('div', { style: style.header },
                h('span', null, t('title')),
                h('div', { style: style.headerButtons },
                  h('button', {
                    type: 'button',
                    style: style.button,
                    disabled: probing,
                    'aria-busy': probing ? 'true' : 'false',
                    onClick: () => { void diagnose() },
                  },
                  probing ? h('span', { className: spinnerStyle, style: style.spinner, 'aria-hidden': true }) : null,
                  t('diagnose')),
                  h('button', {
                    type: 'button',
                    style: style.button,
                    disabled: busy,
                    'aria-busy': busy ? 'true' : 'false',
                    onClick: () => { void refresh() },
                  },
                  busy ? h('span', { className: spinnerStyle, style: style.spinner, 'aria-hidden': true }) : null,
                  t('refresh')))),
              shown.map(entry => h('div', { style: style.row, key: entry.provider },
                h('span', {
                  style: typeof entry.platformUrl === 'string' ? style.nameOpen : style.name,
                  title: typeof entry.platformUrl === 'string' ? hostOf(entry.platformUrl) : undefined,
                  onClick: typeof entry.platformUrl === 'string'
                    ? event => {
                        event.stopPropagation()
                        openPlatform(entry.platformUrl)
                      }
                    : undefined,
                },
                  entry.displayName,
                  focus !== undefined && entry.provider === focus.provider
                    ? h('span', { style: style.badgeTag }, t('current'))
                    : null,
                  typeof entry.platformUrl === 'string'
                    ? h('button', {
                        type: 'button',
                        style: style.linkButton,
                        title: hostOf(entry.platformUrl),
                        onClick: event => {
                          event.stopPropagation()
                          openPlatform(entry.platformUrl)
                        },
                      }, '↗')
                    : null),
                h('span', { style: entry.status === 'ready' ? style.value : style.muted, title: entry.error ?? undefined },
                  entry.status === 'ready' ? amountLabel(entry) : '-',
                  entry.stale === true ? h('span', { style: style.muted }, ` · ${t('stale')}`) : null))),
              visibleProbe === undefined || visibleProbe.length === 0
                ? null
                : h('div', { style: style.probe }, probeRows(visibleProbe)),
              snapshot?.updatedAt
                ? h('div', { style: style.row },
                    h('span', { style: style.muted }, t('refreshed', { time: formatTime(snapshot.updatedAt) })))
                : null)
          : null)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.locale.register('balance-monitor', DICTIONARY, 'balance-monitor: dictionaries')
        const t = ctx.locale.bind('balance-monitor')
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'balance-monitor',
          order: 50,
          label: () => t('title'),
        }, props => h(BalanceBadge, { t, ctx, sessionId: props.sessionId })))
      },
    }
  },
})
