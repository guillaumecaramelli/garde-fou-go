import { expect, mock, test } from 'claude-code/testing'

// Le crochet « boîte fermée seule » ne touche que les questions du garde-fou.
test('une question posée par Claude lui-même reste telle quelle', async ($, on) => {
  mock.clock(on)
  on('tool.call', { tool: 'AskUserQuestion' }, () => ({
    result: { questions: [], answers: { 'Quel format ?': 'PNG' }, afkTimeoutMs: 60_000 } as never,
  }))

  const r = await $.tool.call({
    tool: 'AskUserQuestion',
    questions: [
      {
        question: 'Quel format ?',
        header: 'Export',
        multiSelect: false,
        options: [
          { label: 'PNG', description: '' },
          { label: 'PSD', description: '' },
        ],
      },
    ],
  })

  expect((r.result as { answers?: Record<string, string> } | undefined)?.answers?.['Quel format ?']).toBe('PNG')
})
