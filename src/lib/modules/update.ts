import { compare, diff } from 'semver'

import native from './native'

import { version } from '$app/env'

async function compareVersions (): Promise<'ui' | 'client' | undefined> {
  try {
    const nativeVersion = await native.version()
    const releaseType = diff(version, nativeVersion)
    if (!releaseType) return
    if (releaseType === 'patch') return

    return compare(version, nativeVersion) === -1 ? 'ui' : 'client'
  } catch (error) {
    console.error('Failed to compare the interface and native versions', error)
  }
}

export const outdatedComponent = compareVersions()

export const uiUpdate = new Promise(resolve => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })
})
