import { describe, it, expect, vi } from 'vitest'
import { generateWithAI } from '../../server/generation'
import { input } from '../fixtures/generation'

export const content = {
  title: 'TypeScript',
  summary: 'Aprenda tipos',
  modules: [
    {
      id: 'm1',
      title: 'Tipos',
      description: 'Tipos básicos',
      level: 'intermediate',
      activities: [
        {
          id: 'a1',
          title: 'Praticar tipos',
          description: 'Declare variáveis',
          duration: { amount: 30, unit: 'minutes' },
          scheduledDate: '2099-01-01',
          completed: false,
          materials: [
            {
              id: 'r1',
              title: 'Handbook',
              type: 'article',
              url: 'https://www.typescriptlang.org/docs/handbook/',
              author: 'TypeScript',
              isFree: true,
            },
          ],
        },
      ],
    },
  ],
}
const completion = (body = content) => ({
  choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(body) } }],
  usage: { prompt_tokens: 100, completion_tokens: 200 },
})

describe('AI backend provider', () => {
  it('sends versioned structured instructions without learner PII, validates and measures usage', async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify(completion())))
    const result = await generateWithAI(input, 2, 'server-secret', request)
    const options = request.mock.calls[0][1]
    expect(options.headers.Authorization).toBe('Bearer server-secret')
    const body = JSON.parse(options.body)
    expect(body.response_format.type).toBe('json_schema')
    expect(body.messages[1].content).not.toContain(input.learner.email)
    expect(result.trail.generationVersion).toBe(2)
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 200 })
  })
  it('sends only supported string formats while retaining local URL validation', async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify(completion())))
    await generateWithAI(input, 1, 'key', request)
    const body = JSON.parse(request.mock.calls[0][1].body)
    const formats: string[] = []
    function collectFormats(value: unknown): void {
      if (!value || typeof value !== 'object') return
      const node = value as Record<string, unknown>
      if (typeof node.format === 'string') formats.push(node.format)
      Object.values(node).forEach(collectFormats)
    }
    collectFormats(body.response_format.json_schema.schema)
    const supportedFormats = [
      'date-time',
      'time',
      'date',
      'duration',
      'email',
      'hostname',
      'ipv4',
      'ipv6',
      'uuid',
    ]
    expect(formats.length).toBeGreaterThan(0)
    expect(formats.every((format) => supportedFormats.includes(format))).toBe(true)
    const remoteUrl =
      body.response_format.json_schema.schema.properties.modules.items.properties.activities.items
        .properties.materials.items.properties.url
    expect(new RegExp(remoteUrl.pattern).test('https://www.typescriptlang.org/docs/')).toBe(true)
    expect(new RegExp(remoteUrl.pattern).test('file:///private/secret')).toBe(false)
    const invalidContent = structuredClone(content)
    invalidContent.modules[0].activities[0].materials[0].url = 'https://'
    const invalidResponse = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(completion(invalidContent))))
    await expect(generateWithAI(input, 1, 'key', invalidResponse)).rejects.toMatchObject({
      reason: 'invalid',
    })
  })
  it.each([
    { choices: [{ finish_reason: 'stop', message: { refusal: 'unsafe' } }] },
    { choices: [{ finish_reason: 'length', message: {} }] },
    { choices: [{ finish_reason: 'stop', message: { content: '{}' } }] },
    completion({
      ...content,
      modules: [
        {
          ...content.modules[0],
          activities: [{ ...content.modules[0].activities[0], scheduledDate: '2098-01-01' }],
        },
      ],
    }),
  ])('rejects refusal, truncation, invalid schemas and incoherent schedules', async (payload) => {
    await expect(
      generateWithAI(
        input,
        1,
        'key',
        vi.fn().mockResolvedValue(new Response(JSON.stringify(payload))),
      ),
    ).rejects.toThrow()
  })
  it('rejects upstream unavailability', async () => {
    await expect(
      generateWithAI(input, 1, 'key', vi.fn().mockResolvedValue(new Response('', { status: 503 }))),
    ).rejects.toMatchObject({ reason: 'unavailable', providerStatus: 503 })
  })
})

describe('provider cancellation and operation metrics', () => {
  it('honors cancellation and reports bounded provider failure', async () => {
    const controller = new AbortController()
    controller.abort()
    const request = vi.fn().mockImplementation((_url, options) => {
      expect(options.signal.aborted).toBe(true)
      throw new DOMException('cancelled', 'AbortError')
    })
    await expect(
      generateWithAI(input, 1, 'secret', request, { signal: controller.signal }),
    ).rejects.toMatchObject({ reason: 'timeout' })
  })
  it('correlates usage with requestId without logging questionnaire or secret', async () => {
    const output = vi.spyOn(console, 'info').mockImplementation(() => {})
    try {
      await generateWithAI(
        input,
        1,
        'secret-value',
        vi.fn().mockResolvedValue(new Response(JSON.stringify(completion()))),
        { requestId: 'trace-operation' },
      )
      const logged = output.mock.calls.map((call) => JSON.parse(String(call[0])))
      expect(logged).toContainEqual(
        expect.objectContaining({
          event: 'provider.consumed',
          requestId: 'trace-operation',
          inputTokens: 100,
          outputTokens: 200,
        }),
      )
      expect(JSON.stringify(logged)).not.toContain(input.learner.email)
      expect(JSON.stringify(logged)).not.toContain('secret-value')
    } finally {
      output.mockRestore()
    }
  })
})
