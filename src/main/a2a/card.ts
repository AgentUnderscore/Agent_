import type { AgentCard, AgentSkill } from '@a2a-js/sdk'
import type { ResolvedExposure } from './exposures'

/**
 * When to use: an available exposure needs its A2A v1.0 agent card built for
 * the server's current base URL and JSON-RPC route.
 */
export function buildAgentCard(exposure: ResolvedExposure, baseUrl: string): AgentCard {
  const url = `${baseUrl}/a2a/${exposure.id}`
  const skill: AgentSkill = {
    id: exposure.id,
    name: exposure.name,
    description: exposure.description,
    tags: [exposure.kind],
    examples: [],
    inputModes: ['text/plain'],
    outputModes: ['text/plain'],
    securityRequirements: []
  }
  return {
    name: exposure.name,
    description: exposure.description,
    supportedInterfaces: [
      {
        url,
        protocolBinding: 'JSONRPC',
        tenant: '',
        protocolVersion: '1.0'
      }
    ],
    provider: undefined,
    version: '1.0.0',
    capabilities: {
      streaming: true,
      pushNotifications: false,
      extensions: [],
      extendedAgentCard: false
    },
    securitySchemes: {},
    securityRequirements: [],
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/plain'],
    skills: [skill],
    signatures: []
  }
}
