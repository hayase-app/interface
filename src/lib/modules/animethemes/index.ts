import { Client, cacheExchange, fetchExchange } from '@urql/core'
import Debug from 'debug'
import { initGraphQLTada } from 'gql.tada'

import type { introspection } from './graphql-env'

const gql = initGraphQLTada<{ introspection: introspection }>()

const client = new Client({
  url: 'https://graphql.animethemes.moe',
  // the API only accepts POST requests
  preferGetMethod: false,
  exchanges: [cacheExchange, fetchExchange]
})

const debug = Debug('ui:animethemes')

const Themes = gql(`
  query Themes($id: [Int!]) {
    findAnimeByExternalSite(site: ANILIST, id: $id) {
      id,
      animethemes(first: 500) {
        id,
        type,
        song {
          id,
          title {
            romaji
          },
          performances(first: 100) {
            id,
            artist {
              id,
              name {
                main
              }
            }
          }
        },
        animethemeentries(first: 100) {
          id,
          episodes,
          version,
          videos(first: 100) {
            nodes {
              id,
              link
            }
          }
        }
      }
    }
  }
`)

export async function themes (id: number) {
  debug('fetching themes for id', id)
  const res = await client.query(Themes, { id: [id] })
  if (res.error) debug('failed to fetch themes for id', id, res.error)
  return res.data?.findAnimeByExternalSite ?? []
}
