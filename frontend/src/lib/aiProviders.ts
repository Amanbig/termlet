export interface AIProviderDef {
  id: string;
  label: string;
  defaultBaseURL: string;
  requiresKey: boolean;
  keyPlaceholder: string;
  urlPlaceholder: string;
}

export const AI_PROVIDERS: AIProviderDef[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    defaultBaseURL: 'https://api.openai.com/v1',
    requiresKey: true,
    keyPlaceholder: 'sk-...',
    urlPlaceholder: 'https://api.openai.com/v1',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    defaultBaseURL: 'https://api.anthropic.com',
    requiresKey: true,
    keyPlaceholder: 'sk-ant-...',
    urlPlaceholder: 'https://api.anthropic.com',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultBaseURL: 'https://generativelanguage.googleapis.com/v1beta',
    requiresKey: true,
    keyPlaceholder: 'AIza...',
    urlPlaceholder: 'https://generativelanguage.googleapis.com/v1beta',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultBaseURL: 'https://openrouter.ai/api/v1',
    requiresKey: true,
    keyPlaceholder: 'sk-or-...',
    urlPlaceholder: 'https://openrouter.ai/api/v1',
  },
  {
    id: 'groq',
    label: 'Groq',
    defaultBaseURL: 'https://api.groq.com/openai/v1',
    requiresKey: true,
    keyPlaceholder: 'gsk_...',
    urlPlaceholder: 'https://api.groq.com/openai/v1',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultBaseURL: 'https://api.deepseek.com/v1',
    requiresKey: true,
    keyPlaceholder: 'sk-...',
    urlPlaceholder: 'https://api.deepseek.com/v1',
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    defaultBaseURL: 'https://api.mistral.ai/v1',
    requiresKey: true,
    keyPlaceholder: 'Enter Mistral API key',
    urlPlaceholder: 'https://api.mistral.ai/v1',
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    defaultBaseURL: 'https://api.x.ai/v1',
    requiresKey: true,
    keyPlaceholder: 'xai-...',
    urlPlaceholder: 'https://api.x.ai/v1',
  },
  {
    id: 'together',
    label: 'Together AI',
    defaultBaseURL: 'https://api.together.xyz/v1',
    requiresKey: true,
    keyPlaceholder: 'Enter Together API key',
    urlPlaceholder: 'https://api.together.xyz/v1',
  },
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    defaultBaseURL: 'http://127.0.0.1:11434/v1',
    requiresKey: false,
    keyPlaceholder: 'Optional for local server',
    urlPlaceholder: 'http://127.0.0.1:11434/v1',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (Local)',
    defaultBaseURL: 'http://127.0.0.1:1234/v1',
    requiresKey: false,
    keyPlaceholder: 'Optional for local server',
    urlPlaceholder: 'http://127.0.0.1:1234/v1',
  },
  {
    id: 'custom',
    label: 'Custom (OpenAI-compatible)',
    defaultBaseURL: '',
    requiresKey: false,
    keyPlaceholder: 'Optional Bearer token / key',
    urlPlaceholder: 'https://your-endpoint.example/v1',
  },
];

export const AI_PROVIDER_MAP: Record<string, AIProviderDef> = Object.fromEntries(
  AI_PROVIDERS.map((p) => [p.id, p])
);

export function getAIProvider(id?: string): AIProviderDef {
  return AI_PROVIDER_MAP[(id || '').toLowerCase()] || AI_PROVIDER_MAP.openai;
}
