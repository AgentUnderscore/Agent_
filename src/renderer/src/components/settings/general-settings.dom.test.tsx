// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { label } from '../../../../shared/labels'
import { useAppStore } from '@/stores/app-store'
import { GeneralSettings } from './general-settings'

const initialAppState = useAppStore.getState()

afterEach(() => {
  cleanup()
  useAppStore.setState(initialAppState, true)
})

describe('GeneralSettings application name', () => {
  it.each([
    ['stable', label('app.name')],
    ['dev', `${label('app.name')} ${label('app.channel.dev')}`],
    ['beta', `${label('app.name')} ${label('app.channel.beta')}`]
  ] as const)('shows the %s channel application name', (appChannel, expected) => {
    useAppStore.setState({ appChannel })
    render(<GeneralSettings />)

    const application = screen.getByRole('region', {
      name: label('settings.general.application')
    })
    expect(within(application).getByText(label('settings.general.appName'))).toBeTruthy()
    expect(within(application).getByText(expected)).toBeTruthy()
  })
})
