/** Installers of the Persistant ADE client carry this version suffix, such as 1.4.315-persistant.1. */
export function isPersistantBuild(version: string): boolean {
  return /-persistant\.\d+$/u.test(version)
}

/** Its own profile: an earlier Persistant client may have bound its hosts to the official server. */
export const PERSISTANT_PROFILE_NAME = 'Persistant ADE'
