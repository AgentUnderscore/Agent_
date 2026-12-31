import { label } from '../../../../shared/labels'
import type { Project } from '../../../../shared/project-types'

/** Option value for the clear, no-folder selection. */
export const NO_FOLDER = '__room_no_folder__'
/** Option value for a browsed path or a project that left the list. */
export const TEMP_FOLDER = '__room_temp_folder__'
const PROJECT_PREFIX = 'project:'

/** One folder selector option; values stay unique even when paths repeat. */
export interface FolderOption {
  value: string
  label: string
}

/** Options, effective value and missing-project state for the folder field. */
export interface FolderFieldState {
  options: FolderOption[]
  value: string
  missing: boolean
}

/** Stable unique option value for one registered project at its folder path. */
export function projectFolderValue(id: string, folder: string): string {
  return `${PROJECT_PREFIX}${id.length}:${id}:${folder}`
}

function matchesProject(project: Project, choice: string): boolean {
  return projectFolderValue(project.id, project.folder) === choice
}

/** Build the folder options and resolve the current selection against them. */
export function folderFieldState(
  projects: Project[],
  folder: string,
  choice: string
): FolderFieldState {
  const options: FolderOption[] = [{ value: NO_FOLDER, label: label('rooms.create.folderNone') }]
  const seen = new Set<string>([NO_FOLDER])
  for (const project of projects) {
    const value = projectFolderValue(project.id, project.folder)
    if (seen.has(value)) continue
    seen.add(value)
    options.push({
      value,
      label: label('rooms.create.projectOption', { name: project.name, path: project.folder })
    })
  }
  if (choice === NO_FOLDER || folder.trim() === '') {
    return { options, value: NO_FOLDER, missing: false }
  }
  if (choice === TEMP_FOLDER) {
    options.push({ value: TEMP_FOLDER, label: folder })
    return { options, value: TEMP_FOLDER, missing: false }
  }
  if (choice.startsWith(PROJECT_PREFIX)) {
    if (projects.some((project) => matchesProject(project, choice))) {
      return { options, value: choice, missing: false }
    }
    options.push({ value: choice, label: folder })
    return { options, value: choice, missing: true }
  }
  return { options, value: NO_FOLDER, missing: false }
}

/** Map one selected option value to the stored choice and folder path. */
export function selectFolderValue(
  value: string,
  projects: Project[]
): { choice: string; folder: string } | null {
  if (value === NO_FOLDER) return { choice: NO_FOLDER, folder: '' }
  if (!value.startsWith(PROJECT_PREFIX)) return null
  const project = projects.find((item) => matchesProject(item, value))
  if (!project) return null
  return { choice: value, folder: project.folder }
}

/** A browsed folder selects its project when registered, else stays temporary. */
export function browsedFolder(
  path: string,
  projects: Project[]
): { choice: string; folder: string } {
  const match = projects.find((project) => project.folder === path)
  if (match) return { choice: projectFolderValue(match.id, match.folder), folder: path }
  return { choice: TEMP_FOLDER, folder: path }
}
