import gql from './gql'

export const FullMediaList = gql(`
  fragment FullMediaList on MediaList @_unmask {
    id,
    mediaId,
    status,
    progress,
    repeat,
    score(format: POINT_10),
    customLists(asArray: true)
  }
`)

export const UserListMedia = gql(`
  fragment UserListMedia on Media @_unmask {
    title {
      userPreferred
    },
    id,
    status,
    nextAiringEpisode {
      episode,
      airingAt
    }
  }
`)

// cant include mediaListEntry in here, because AL API doesn't return data for it on the 3rd edge of relations
const RelationMedia = gql(`
  fragment RelationMedia on Media @_unmask {
    id,
    status,
    format,
    episodes,
    title { userPreferred }
  }
`)

const EdgeMedia = gql(`
  fragment EdgeMedia on Media @_unmask {
    ...RelationMedia,
    coverImage { extraLarge },
    type,
    episodes,
    synonyms,
    season,
    seasonYear,
    relations {
      edges {
        relationType(version:3),
        node {
          ...RelationMedia,
          type,
          coverImage { extraLarge }
        }
      }
    },
    startDate {
      year,
      month,
      day
    },
    endDate {
      year,
      month,
      day
    }
  }
`, [RelationMedia])

export const MediaEdgeFrag = gql(`
  fragment MediaEdgeFrag on MediaEdge @_unmask {
    relationType(version:3),
    node {
      ...EdgeMedia
    }
  }
`, [EdgeMedia])

// AL returns at most 25 nodes per page, even if perPage is higher, so series with more than 25 episodes need a 2nd page
export const AiredSchedule = gql(`
  fragment AiredSchedule on Media @_unmask {
    aired: airingSchedule(page: 1, perPage: 25) {
      n: nodes {
        a: airingAt,
        e: episode
      }
    },
    aired2: airingSchedule(page: 2, perPage: 25) {
      n: nodes {
        a: airingAt,
        e: episode
      }
    }
  }
`)

export const FullMedia = gql(`
  fragment FullMedia on Media @_unmask {
id,
idMal,
title {
  romaji,
  english,
  native,
  userPreferred
},
description(asHtml: false),
season,
seasonYear,
format,
status,
episodes,
duration,
weightedScore,
genres,
isFavourite,
coverImage {
  extraLarge,
  medium,
  color,
},
source,
countryOfOrigin,
isAdult,
bannerImage,
synonyms,
nextAiringEpisode {
  episode,
  airingAt
},
previousAiringEpisode {
  episode
},
startDate {
  year,
  month,
  day
},
trailer {
  id,
  site
},
tags {
  id,
  name,
  isMediaSpoiler,
  isGeneralSpoiler,
  rank,
  isAdult
},
studios(isMain: true) {
  nodes {
    id,
    name
  }
},
notaired: airingSchedule(page: 1, perPage: 50, notYetAired: true) {
  n: nodes {
    a: airingAt,
    e: episode
  }
},
relations {
  edges {
    ...MediaEdgeFrag
  }
}
}`, [MediaEdgeFrag])

export const UserFrag = gql(`
  fragment UserFrag on User @_unmask {
    id,
    bannerImage,
    about,
    isFollowing,
    isFollower,
    donatorBadge,
    options {
      profileColor
    },
    createdAt,
    name,
    avatar {
      large
    },
    statistics {
      anime {
        count,
        minutesWatched,
        episodesWatched,
        genres(limit: 3, sort: COUNT_DESC) {
          genre,
          count
        }
      }
    }
  }
`)

export const Search = gql(`
  query Search($page: Int, $perPage: Int, $search: String, $genre: [String], $tag: [String], $format: [MediaFormat], $status: [MediaStatus], $statusNot: [MediaStatus], $season: MediaSeason, $seasonYear: Int, $isAdult: Boolean, $sort: [MediaSort], $onList: Boolean, $ids: [Int], $nsfw: [String]) {
    Page(page: $page, perPage: $perPage) {
      pageInfo {
        hasNextPage
      },
      media(type: ANIME, format_not: MUSIC, id_in: $ids, search: $search, genre_in: $genre, tag_in: $tag, format_in: $format, status_in: $status, status_not_in: $statusNot, season: $season, seasonYear: $seasonYear, isAdult: $isAdult, sort: $sort, onList: $onList, genre_not_in: $nsfw) {
        ...FullMedia
      }
    }
  }
`, [FullMedia])

export const IDMedia = gql(`
  query IDMedia($id: Int!) {
    Media(id: $id, type: ANIME) {
      ...FullMedia
    }
  }
`, [FullMedia])

export const IDAired = gql(`
  query IDAired($id: Int!) {
    Media(id: $id, type: ANIME) {
      id,
      ...AiredSchedule
    }
  }
`, [AiredSchedule])

export const IDCard = gql(`
  query IDCard($id: Int!) {
      Media(id: $id, type: ANIME) {
        id,
        title { userPreferred },
        coverImage { medium }
      }
    }
  `)

export const IDCards = gql(`
  query IDCards($ids: [Int]!) {
    Page(perPage: 50) {
      media(id_in: $ids, type: ANIME) {
        id,
        title { userPreferred },
        coverImage { medium }
      }
    }
  }
`)

export const User = gql(`
  query User($id: Int!) {
    User(id: $id) {
      ...UserFrag
    }
  }
`, [UserFrag])

export const Viewer = gql(`
  query Viewer {
    Viewer {
      ...UserFrag,
      mediaListOptions {
        animeList {
          customLists
        }
      },
      options {
        titleLanguage,
        displayAdultContent
      }
    }
  }
`, [UserFrag])

// only the sequel section reads relations, and it only reads the completed list
export const UserLists = gql(`
  query UserLists($id: Int) {
    MediaListCollection(userId: $id, type: ANIME, status_not_in: [COMPLETED], sort: UPDATED_TIME_DESC) {
      lists {
        status,
        entries {
          id,
          ...FullMediaList,
          media {
            ...UserListMedia
          }
        }
      }
    }
    completed: MediaListCollection(userId: $id, type: ANIME, status_in: [COMPLETED], forceSingleCompletedList: true, sort: UPDATED_TIME_DESC) {
      lists {
        status,
        entries {
          id,
          ...FullMediaList,
          media {
            ...UserListMedia,
            relations {
              edges {
                relationType(version:3)
                node {
                  id
                }
              }
            }
          }
        }
      }
    }
  }
`, [UserListMedia, FullMediaList])

export const UpdateUser = gql(`
  mutation UpdateUser($lists: [String], $adult: Boolean, $language: UserTitleLanguage) {
    UpdateUser(animeListOptions: { customLists: $lists }, displayAdultContent: $adult, titleLanguage: $language) {
      ...UserFrag,
      mediaListOptions {
        animeList {
          customLists
        }
      },
      options {
        titleLanguage,
        displayAdultContent
      }
    }
  }
`, [UserFrag])

// the user lists read nextAiringEpisode, so a schedule fetch also updates continue watching. episode and airingAt share 1 cache record, so always select both
export const ScheduleMedia = gql(`
  fragment ScheduleMedia on Media @_unmask {
    id,
    coverImage { extraLarge, color },
    title {
      userPreferred
    }
    nextAiringEpisode {
      episode,
      airingAt
    }
    ...AiredSchedule,
    notaired: airingSchedule(page: 1, perPage: 50, notYetAired: true) {
      n: nodes {
        a: airingAt,
        e: episode
      }
    }
  }
`, [AiredSchedule])

export const Schedule = gql(`
  query Schedule($seasonCurrent: MediaSeason, $seasonYearCurrent: Int, $seasonLast: MediaSeason, $seasonYearLast: Int, $seasonNext: MediaSeason, $seasonYearNext: Int, $onList: Boolean, $ids: [Int], $formatNot: MediaFormat, $nsfw: [String]) {
    curr1: Page(page: 1) {
      media(type: ANIME, season: $seasonCurrent, seasonYear: $seasonYearCurrent, format_not: $formatNot, onList: $onList, id_in: $ids, genre_not_in: $nsfw) {
        ...ScheduleMedia
      }
    }
    curr2: Page(page: 2) {
      media(type: ANIME, season: $seasonCurrent, seasonYear: $seasonYearCurrent, format_not: $formatNot, onList: $onList, id_in: $ids, genre_not_in: $nsfw) {
        ...ScheduleMedia
      }
    }
    curr3: Page(page: 3) {
      media(type: ANIME, season: $seasonCurrent, seasonYear: $seasonYearCurrent, format_not: $formatNot, onList: $onList, id_in: $ids, genre_not_in: $nsfw) {
        ...ScheduleMedia
      }
    }
    residue: Page(page: 1) {
      media(type: ANIME, season: $seasonLast, seasonYear: $seasonYearLast, status_in: [RELEASING, HIATUS], format_not: $formatNot, onList: $onList, id_in: $ids, genre_not_in: $nsfw) {
        ...ScheduleMedia
      }
    },
    residueFinished: Page(page: 1) {
      media(type: ANIME, season: $seasonLast, seasonYear: $seasonYearLast, status: FINISHED, episodes_greater: 11, format_not: $formatNot, onList: $onList, id_in: $ids, genre_not_in: $nsfw) {
        ...ScheduleMedia
      }
    },
    next1: Page(page: 1) {
      media(type: ANIME, season: $seasonNext, seasonYear: $seasonYearNext, sort: [START_DATE], format_not: $formatNot, onList: $onList, id_in: $ids, genre_not_in: $nsfw) {
        ...ScheduleMedia
      }
    },
    next2: Page(page: 2) {
      media(type: ANIME, season: $seasonNext, seasonYear: $seasonYearNext, sort: [START_DATE], format_not: $formatNot, onList: $onList, id_in: $ids, genre_not_in: $nsfw) {
        ...ScheduleMedia
      }
    }
  }
`, [ScheduleMedia])

export const Following = gql(`
  query Following($id: Int!) {
    following: Page {
      mediaList(mediaId: $id, isFollowing: true, sort: UPDATED_TIME_DESC) {
        id,
        status,
        score,
        progress,
        user {
          ...UserFrag
        }
      }
    }
  }
`, [UserFrag])

export const FollowingMany = gql(`
  query FollowingMany($ids: [Int]!) {
    Page {
      mediaList(mediaId_in: $ids, isFollowing: true, sort: UPDATED_TIME_DESC) {
        id,
        status,
        score,
        progress,
        media {
          id
        },
        user {
          ...UserFrag
        }
      }
    }
  }
`, [UserFrag])

// AL API is dog, fullmedialist is NULL when queried inside media..., it's possible this can cause cache loops, but there's no other way to do this!!!
export const Entry = gql(`
  mutation Entry($lists: [String], $id: Int!, $status: MediaListStatus, $progress: Int, $repeat: Int, $score: Int) {
    SaveMediaListEntry(mediaId: $id, status: $status, progress: $progress, repeat: $repeat, scoreRaw: $score, customLists: $lists) {
      id,
      ...FullMediaList,
      media {
        id
      }
    }
  }
`, [FullMediaList])

export const DeleteEntry = gql(`
  mutation DeleteEntry($id: Int!) {
    DeleteMediaListEntry(id: $id) {
      deleted
    }
  }
`)

export const ToggleFavourite = gql(`
  mutation ToggleFavourite($id: Int!) {
    ToggleFavourite(animeId: $id) { anime { nodes { id } } } 
  }
`)

export const ThreadFrag = gql(`
  fragment ThreadFrag on Thread @_unmask {
    id,
    title,
    body,
    userId,
    replyCount,
    viewCount,
    isLocked,
    isSubscribed,
    isLiked,
    likeCount,
    repliedAt,
    createdAt,
    user {
      ...UserFrag
    },
    categories {
      id,
      name
    }
  }
`, [UserFrag])

export const Threads = gql(`
  query Threads($id: Int!, $page: Int, $perPage: Int) {
    threads: Page(page: $page, perPage: $perPage) {
      pageInfo {
        hasNextPage,
        total
      },
      threads(mediaCategoryId: $id, sort: ID_DESC) {
        ...ThreadFrag
      }
    }
  }
`, [ThreadFrag])

export const Thread = gql(`
  query Thread($threadId: Int!) {
    Thread(id: $threadId) {
      ...ThreadFrag
    }
  }
`, [ThreadFrag])

export const CommentFrag = gql(`
  fragment CommentFrag on ThreadComment @_unmask {
    id,
    comment,
    isLiked,
    likeCount,
    createdAt,
    user {
      ...UserFrag
    },
    childComments,
    isLocked
  }
`, [UserFrag])

// AL in their infinite wisdom decided to make childComments infer the schema of the parent comment, but fragments break it, so we can't use any fragments here
export const Comments = gql(`
  query Comments($threadId: Int, $page: Int) {
    Page(page: $page, perPage: 15) {
      pageInfo {
        hasNextPage,
        total
      }
      threadComments(threadId: $threadId) {
        id,
        comment,
        isLiked,
        likeCount,
        createdAt,
        user {
          id,
          bannerImage,
          about,
          isFollowing,
          isFollower,
          donatorBadge,
          options {
            profileColor
          },
          createdAt,
          name,
          avatar {
            large
          },
          statistics {
            anime {
              count,
              minutesWatched,
              episodesWatched,
              genres(limit: 3, sort: COUNT_DESC) {
                genre,
                count
              }
            }
          }
        },
        childComments,
        isLocked
      }
    }
  }
`)

export const ToggleLike = gql(`
  mutation ToggleLike ($id: Int!, $type: LikeableType!) {
    ToggleLikeV2(id: $id, type: $type) {
      ... on Thread {
        id
        likeCount
        isLiked
      }
      ... on ThreadComment {
        id
        likeCount
        isLiked
      }
    }
  }
`)

export const SaveThreadComment = gql(`
  mutation SaveThreadComment ($id: Int, $threadId: Int, $parentCommentId: Int, $comment: String) {
    SaveThreadComment(id: $id, threadId: $threadId, parentCommentId: $parentCommentId, comment: $comment) {
      ...CommentFrag
    }
  }
`, [CommentFrag])

export const DeleteThreadComment = gql(`
  mutation DeleteThreadComment ($id: Int) {
    DeleteThreadComment(id: $id) {
      deleted
    }
  }
`)

export const RecrusiveRelations = gql(`
  query RecrusiveRelations ($ids: [Int]!) {
    Page {
      pageInfo { hasNextPage },
      media(id_in: $ids, type: ANIME) {
        ...RelationMedia,
        relations {
          edges {
            relationType(version:3),
            node {
              type,
              ...RelationMedia,
              relations {
                edges {
                  relationType(version:3),
                  node {
                    type,
                    ...RelationMedia
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`, [RelationMedia])

export const AnimePage = gql(`
  query AnimePage($id: Int!) {
    Media(id: $id, type: ANIME) {
      ...FullMedia,
      ...AiredSchedule,
      recommendations(sort: [RATING_DESC, ID], perPage: 24) {
        nodes {
          id,
          rating,
          mediaRecommendation {
            ...EdgeMedia
          }
        }
      }
    },
    following: Page {
      mediaList(mediaId: $id, isFollowing: true, sort: UPDATED_TIME_DESC) {
        id,
        status,
        score,
        progress,
        user {
          ...UserFrag
        }
      }
    },
    threads: Page(perPage: 16) {
      pageInfo {
        hasNextPage,
        total
      },
      threads(mediaCategoryId: $id, sort: ID_DESC) {
        ...ThreadFrag
      }
    }
  }
`, [FullMedia, AiredSchedule, ThreadFrag, UserFrag, EdgeMedia])
