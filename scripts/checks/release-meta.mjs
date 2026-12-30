#!/usr/bin/env node
/**
 * release-meta.mjs -- validate the release tag against package.json and derive
 * the update channel and GitHub release flags for the release workflow.
 *
 * Release protocol:
 *   - stable:      package version X.Y.Z, tag vX.Y.Z -> channel latest, release
 *   - prerelease:  package version X.Y.Z-beta.N, tag vX.Y.Z-beta.N -> channel beta, prerelease
 * Other prerelease identifiers are rejected so the app's beta channel always maps
 * to the same metadata filename.
 *
 * Usage: node scripts/checks/release-meta.mjs [--tag <tag>] [--github-output]
 * Env: RELEASE_TAG (used by the workflow for tag pushes; empty for manual runs)
 */

import { appendFileSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const STABLE = /^\d+\.\d+\.\d+$/
const BETA = /^\d+\.\d+\.\d+-beta\.\d+$/

/** Validate a version/tag pair and return the release metadata. */
export function releaseMeta(version, tag = '') {
  if (!STABLE.test(version) && !BETA.test(version)) {
    throw new Error(
      `Unsupported package version "${version}". Use X.Y.Z for stable or X.Y.Z-beta.N for prerelease.`
    )
  }
  const prerelease = BETA.test(version)
  if (tag && tag !== `v${version}`) {
    throw new Error(
      `Tag "${tag}" does not match package.json version "${version}" (expected v${version}).`
    )
  }
  return {
    version,
    tag: tag || `v${version}`,
    publish: Boolean(tag),
    channel: prerelease ? 'beta' : 'latest',
    releaseType: prerelease ? 'prerelease' : 'release',
    prerelease
  }
}

function main() {
  const argv = process.argv.slice(2)
  const tagFlag = argv.indexOf('--tag')
  const explicitTag = tagFlag >= 0 ? argv[tagFlag + 1] : undefined
  const tag = explicitTag !== undefined ? explicitTag : (process.env.RELEASE_TAG ?? '')
  const pkg = JSON.parse(readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'))
  const meta = releaseMeta(String(pkg.version), tag)
  if (argv.includes('--github-output')) {
    const output = process.env.GITHUB_OUTPUT
    if (!output) throw new Error('GITHUB_OUTPUT is not set.')
    appendFileSync(
      output,
      [
        `version=${meta.version}`,
        `tag=${meta.publish ? meta.tag : ''}`,
        `publish=${meta.publish}`,
        `channel=${meta.channel}`,
        `release_type=${meta.releaseType}`,
        `prerelease=${meta.prerelease}`,
        ''
      ].join('\n')
    )
    console.log(
      `[release] ${meta.publish ? meta.tag : 'manual build'}: channel ${meta.channel}, ${meta.releaseType}`
    )
    return
  }
  console.log(JSON.stringify(meta, null, 2))
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) {
  try {
    main()
  } catch (error) {
    console.error(`[x] ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
