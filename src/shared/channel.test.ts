import { describe, expect, it } from 'vitest'
import {
  BROKER_PROXY_PORT,
  channelAppId,
  channelBrokerPort,
  channelDataFolder,
  channelLabelKey,
  defaultUpdateChannel,
  resolveAppChannel
} from './channel'

describe('resolveAppChannel', () => {
  it.each([
    ['unpackaged stable', false, '1.2.3', 'dev'],
    ['unpackaged beta', false, '1.2.3-beta.1', 'dev'],
    ['packaged stable', true, '1.2.3', 'stable'],
    ['packaged beta', true, '1.2.3-beta.1', 'beta'],
    ['packaged numbered beta', true, '1.2.3-beta.12', 'beta'],
    ['packaged non-beta prerelease', true, '1.2.3-rc.1', 'stable'],
    ['packaged beta without a number', true, '1.2.3-beta', 'stable']
  ] as const)('resolves %s to %s', (_name, packaged, version, expected) => {
    expect(resolveAppChannel({ packaged, version })).toBe(expected)
  })
})

describe('channel metadata', () => {
  it.each([
    ['stable', 'agent-underscore', 'com.agentunderscore.app', 'stable', null],
    [
      'beta',
      'agent-underscore-beta',
      'com.agentunderscore.app.beta',
      'prerelease',
      'app.channel.beta'
    ],
    ['dev', 'agent-underscore-dev', 'com.agentunderscore.app.dev', 'stable', 'app.channel.dev']
  ] as const)(
    'maps the %s channel to its label, folder, app id and update channel',
    (channel, folder, appId, updateChannel, labelKey) => {
      expect(channelLabelKey(channel)).toBe(labelKey)
      expect(channelDataFolder(channel)).toBe(folder)
      expect(channelAppId(channel)).toBe(appId)
      expect(defaultUpdateChannel(channel)).toBe(updateChannel)
    }
  )
})

describe('channel broker ports', () => {
  it('exposes the stable broker port and neighboring channel ports', () => {
    expect(BROKER_PROXY_PORT).toBe(19879)
    expect(channelBrokerPort('stable')).toBe(19879)
    expect(channelBrokerPort('dev')).toBe(19880)
    expect(channelBrokerPort('beta')).toBe(19881)
  })
})
