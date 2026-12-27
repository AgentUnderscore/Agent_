import { Catalog, type ComponentApi } from '@a2ui/web_core'
import { A2UI_CATALOG_ID, A2UI_PROTOCOL_VERSION } from '../../../../../shared/a2ui'
import { chartComponents } from './catalog-charts'
import { choiceComponents } from './catalog-choice'
import { containerComponents } from './catalog-containers'
import { dataComponents } from './catalog-data'
import { inputComponents } from './catalog-inputs'
import { layoutComponents } from './catalog-layout'
import { mediaComponents } from './catalog-media'

/**
 * When to use: resolve A2UI v1.0 messages an agent sends into the app's own
 * trusted React components. Every entry is allowlisted here; agent payloads can
 * compose them but never ship arbitrary markup, styles or scripts.
 */
export const appCatalog = new Catalog(
  A2UI_CATALOG_ID,
  A2UI_PROTOCOL_VERSION,
  [
    ...layoutComponents,
    ...choiceComponents,
    ...inputComponents,
    ...containerComponents,
    ...mediaComponents,
    ...dataComponents,
    ...chartComponents
  ] as unknown as ComponentApi[],
  [],
  {
    title: 'Agent_ A2UI Catalog',
    description:
      'Catalog of Agent_ chat layout, input, media, data and chart components styled with the app tokens.'
  }
)
