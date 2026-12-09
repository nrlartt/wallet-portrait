import type { SceneId } from '@/src/story/types'
import { useFilmStore } from './store'
import { getSceneById } from './timeline'

/**
 * Local clock for a scene that may be mounted before or after it owns the timeline.
 * Before the scene starts the clock stays on the opening frame. After it ends the
 * clock stays on the last frame, so a transition can hold both plates.
 */
export function useSceneLocal(id: SceneId): number {
  const masterTime = useFilmStore(s => s.masterTime)
  const scene = getSceneById(id)
  const local = masterTime - scene.start
  if (local <= 0) return 0
  if (local >= scene.duration) return scene.duration
  return local
}
