/**
 * dsh-esp-labs · browser half.
 *
 * One sidebar entry ("ESP 实验台") and one full-area panel: the panel is a thin frame around the
 * guide that the host half serves at /esp-labs/. Nothing of the guide is reimplemented here — the
 * iframe keeps the upstream app intact (hash router, 11 languages, simulators, code reader).
 */
window.__ModuleLoader__.load({
  id: 'dsh-esp-labs',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const PANEL_ID = 'esp-labs'
    const BASE = '/esp-labs/'
    const UPSTREAM = 'https://github.com/agharsallah/esp-labs-web'

    const bar = {
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
      padding: '6px 12px',
      minHeight: '34px',
      boxSizing: 'border-box',
      borderBottom: '1px solid color-mix(in srgb, currentColor 14%, transparent)',
      fontSize: '12px',
      lineHeight: 1.4,
      flex: '0 0 auto',
      color: 'inherit',
      opacity: 0.92,
    }

    const title = { fontWeight: 600, letterSpacing: '0.01em' }
    const note = { opacity: 0.6 }
    const spacer = { flex: '1 1 auto' }
    const link = {
      color: 'inherit',
      textDecoration: 'none',
      opacity: 0.75,
      border: '1px solid color-mix(in srgb, currentColor 22%, transparent)',
      borderRadius: '999px',
      padding: '2px 10px',
      whiteSpace: 'nowrap',
    }

    const body = { flex: '1 1 auto', position: 'relative', minHeight: 0, background: 'transparent' }
    const frame = { position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, display: 'block' }

    function Panel() {
      const [failed, setFailed] = React.useState(false)
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, color: 'inherit' } },
        h(
          'div',
          { style: bar },
          h('span', { style: title }, 'ESP32-S3 实验台'),
          h('span', { style: note }, '引脚 · 课程 · 模拟器 · 代码阅读'),
          h('span', { style: spacer }),
          h('span', { style: note }, '内容 © agharsallah · MIT'),
          h(
            'a',
            { href: UPSTREAM, target: '_blank', rel: 'noreferrer noopener', style: link, title: '上游项目' },
            '上游源码 ↗',
          ),
          h('a', { href: BASE, target: '_blank', rel: 'noreferrer noopener', style: link }, '新窗口打开 ↗'),
        ),
        h(
          'div',
          { style: body },
          failed
            ? h(
                'div',
                { style: { padding: '24px', fontSize: '13px', opacity: 0.8 } },
                '静态资源路由 /esp-labs/ 未响应。请检查插件是否启用，或运行 node scripts/verify-route.mjs。',
              )
            : null,
          h('iframe', {
            src: BASE,
            title: 'ESP32-S3 实验台',
            style: frame,
            allow: 'clipboard-read; clipboard-write; fullscreen',
            referrerPolicy: 'no-referrer',
            onError: () => setFailed(true),
          }),
        ),
      )
    }

    function PanelIcon() {
      return h(
        'svg',
        { viewBox: '0 0 20 20', width: 18, height: 18, 'aria-hidden': true, style: { display: 'block' } },
        h('rect', {
          x: 4.5,
          y: 5.5,
          width: 11,
          height: 9,
          rx: 1.4,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.3,
        }),
        h('rect', { x: 8, y: 8.6, width: 4, height: 2.8, rx: 0.5, fill: 'currentColor', opacity: 0.85 }),
        ...[2.5, 5.5, 8.5, 11.5, 14.5].map((x) =>
          h('line', {
            key: `t${x}`,
            x1: x,
            y1: 3.2,
            x2: x,
            y2: 5.5,
            stroke: 'currentColor',
            strokeWidth: 1.1,
            strokeLinecap: 'round',
          }),
        ),
        ...[2.5, 5.5, 8.5, 11.5, 14.5].map((x) =>
          h('line', {
            key: `b${x}`,
            x1: x,
            y1: 14.5,
            x2: x,
            y2: 16.8,
            stroke: 'currentColor',
            strokeWidth: 1.1,
            strokeLinecap: 'round',
          }),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        // The `main` slot renders the panel whose key matches the active sidebar entry.
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_ID, inject: () => ({}) }, Panel),
        )
        // Same seat as the portal, prompt studio and drama panels.
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            { name: 'sidebar.panellist', id: PANEL_ID, order: 36, label: () => 'ESP 实验台' },
            PanelIcon,
          ),
        )
      },
    }
  },
})
