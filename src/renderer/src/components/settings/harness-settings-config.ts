import type { LabelKey } from '../../../../shared/labels'
import type { HarnessId } from '../../../../shared/harness'

/** Label keys for one harness's version, install and update section. */
export interface HarnessCopy {
  versionSection: LabelKey
  installedVersion: LabelKey
  minimumVersion: LabelKey
  latestVersion: LabelKey
  latestUnavailable: LabelKey
  versionUnknown: LabelKey
  notInstalled: LabelKey
  versionPending: LabelKey
  checking: LabelKey
  probeError: LabelKey
  upToDate: LabelKey
  updateRequired: LabelKey
  updateAvailable: LabelKey
  missing: LabelKey
  missingDetail: LabelKey
  installCommand: LabelKey
  openInstall: LabelKey
  checkAgain: LabelKey
  checkingAction: LabelKey
  update: LabelKey
  updating: LabelKey
  latestError: LabelKey
  actionError: LabelKey
  upgradeError: LabelKey
  versionNote: LabelKey
}

/** One installer command paired with the label key naming its platform. */
export interface HarnessInstallCommand {
  labelKey: LabelKey
  command: string
}

/** Everything the version and update section needs for one harness id. */
export interface HarnessSectionConfig {
  id: HarnessId
  installCommands: HarnessInstallCommand[]
  installUrl: string
  minVersion: string
  copy: HarnessCopy
}

/** When to use: mapping a harness id to its label keys for the Settings section. */
export function harnessCopy(id: HarnessId): HarnessCopy {
  return {
    versionSection: `harnesses.${id}.versionSection`,
    installedVersion: `harnesses.${id}.installedVersion`,
    minimumVersion: `harnesses.${id}.minimumVersion`,
    latestVersion: `harnesses.${id}.latestVersion`,
    latestUnavailable: `harnesses.${id}.latestUnavailable`,
    versionUnknown: `harnesses.${id}.versionUnknown`,
    notInstalled: `harnesses.${id}.notInstalled`,
    versionPending: `harnesses.${id}.versionPending`,
    checking: `harnesses.${id}.checking`,
    probeError: `harnesses.${id}.probeError`,
    upToDate: `harnesses.${id}.upToDate`,
    updateRequired: `harnesses.${id}.updateRequired`,
    updateAvailable: `harnesses.${id}.updateAvailable`,
    missing: `harnesses.${id}.missing`,
    missingDetail: `harnesses.${id}.missingDetail`,
    installCommand: `harnesses.${id}.installCommand`,
    openInstall: `harnesses.${id}.openInstall`,
    checkAgain: `harnesses.${id}.checkAgain`,
    checkingAction: `harnesses.${id}.checkingAction`,
    update: `harnesses.${id}.update`,
    updating: `harnesses.${id}.updating`,
    latestError: `harnesses.${id}.latestError`,
    actionError: `harnesses.${id}.actionError`,
    upgradeError: `harnesses.${id}.upgradeError`,
    versionNote: `harnesses.${id}.versionNote`
  }
}
