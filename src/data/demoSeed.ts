import type {
  Album,
  Artist,
  Episode,
  LibrarySnapshot,
  Playlist,
  PlaylistItem,
  Show,
  StreamEvent,
  Track,
  UserProfile,
  VirtualFolder,
} from '../types/domain';
import { createPrng, pickOne, pickWeighted } from '../utils/prng';

/**
 * Deterministic Demo Studio Dataset (2022–2026)
 * - 4,600+ streams (music & podcasts) with realistic chronotype, seasonal shifts, streaks, skips & forgotten obsessions
 * - 228+ Liked Songs (including stale/unplayed, exact/ISRC/fuzzy dupes, orphaned likes, unavailable, and high-skip tracks)
 * - 12 Playlists (curated, read-only followed, mixed music+podcast, local files, messy dupe-heavy)
 * - 16 Followed Shows (active + dormant >6mo + high-backlog)
 * - 48 Saved Episodes with realistic resume_point states
 * - 24 Followed Artists & 18 Saved Albums
 */

export interface DemoDataset {
  profile: UserProfile;
  streams: StreamEvent[];
  library: LibrarySnapshot;
  inferences: string[];
  defaultFolders: VirtualFolder[];
  defaultPinned: string[];
}

interface ArtistBlueprint {
  id: string;
  name: string;
  genres: string[];
  obscurity: number;
  era: string;
  weight: number;
  peakYear?: number;
  dormant?: boolean;
  albums: { id: string; name: string; year: number; tracks: { name: string; durSec: number }[] }[];
}

const ARTIST_BLUEPRINTS: ArtistBlueprint[] = [
  {
    id: 'art_khruangbin',
    name: 'Khruangbin',
    genres: ['funk', 'indie rock', 'neo-soul'],
    obscurity: 34,
    era: '2010s',
    weight: 11,
    albums: [
      {
        id: 'alb_mordechai',
        name: 'Mordechai',
        year: 2020,
        tracks: [
          { name: 'Time (You and I)', durSec: 342 },
          { name: 'So We Won’t Forget', durSec: 298 },
          { name: 'Pelota', durSec: 168 },
          { name: 'First Class', durSec: 286 },
          { name: 'Shida', durSec: 235 },
        ],
      },
      {
        id: 'alb_alala',
        name: 'A LA SALA',
        year: 2024,
        tracks: [
          { name: 'May Ninth', durSec: 192 },
          { name: 'A Love International', durSec: 254 },
          { name: 'Pon Pón', durSec: 179 },
          { name: 'Todavía Viva', durSec: 268 },
        ],
      },
    ],
  },
  {
    id: 'art_fourtet',
    name: 'Four Tet',
    genres: ['electronic', 'ambient', 'house'],
    obscurity: 44,
    era: '2010s',
    weight: 10,
    albums: [
      {
        id: 'alb_sixteen_oceans',
        name: 'Sixteen Oceans',
        year: 2020,
        tracks: [
          { name: 'Baby', durSec: 264 },
          { name: 'Teenage Birdsong', durSec: 205 },
          { name: 'Green', durSec: 250 },
          { name: 'Lush', durSec: 310 },
        ],
      },
      {
        id: 'alb_three',
        name: 'Three',
        year: 2024,
        tracks: [
          { name: 'Loved', durSec: 243 },
          { name: 'Daydream Repeat', durSec: 368 },
          { name: 'Three Drums', durSec: 495 },
          { name: 'Skater', durSec: 256 },
        ],
      },
    ],
  },
  {
    id: 'art_phoebe',
    name: 'Phoebe Bridgers',
    genres: ['indie folk', 'indie rock'],
    obscurity: 22,
    era: '2020s',
    weight: 9,
    peakYear: 2023,
    albums: [
      {
        id: 'alb_punisher',
        name: 'Punisher',
        year: 2020,
        tracks: [
          { name: 'Kyoto', durSec: 184 },
          { name: 'Garden Song', durSec: 219 },
          { name: 'Chinese Satellite', durSec: 217 },
          { name: 'I Know The End', durSec: 344 },
          { name: 'Moon Song', durSec: 277 },
        ],
      },
    ],
  },
  {
    id: 'art_radiohead',
    name: 'Radiohead',
    genres: ['alternative', 'indie rock'],
    obscurity: 14,
    era: '1990s',
    weight: 9,
    albums: [
      {
        id: 'alb_inrainbows',
        name: 'In Rainbows',
        year: 2007,
        tracks: [
          { name: 'Weird Fishes/Arpeggi', durSec: 318 },
          { name: 'Reckoner', durSec: 290 },
          { name: 'Nude', durSec: 255 },
          { name: 'Jigsaw Falling Into Place', durSec: 248 },
          { name: 'All I Need', durSec: 228 },
        ],
      },
      {
        id: 'alb_kida',
        name: 'Kid A',
        year: 2000,
        tracks: [
          { name: 'Everything In Its Right Place', durSec: 251 },
          { name: 'How to Disappear Completely', durSec: 356 },
          { name: 'Idioteque', durSec: 309 },
        ],
      },
    ],
  },
  {
    id: 'art_cleosol',
    name: 'Cleo Sol',
    genres: ['neo-soul', 'r&b'],
    obscurity: 42,
    era: '2020s',
    weight: 8,
    albums: [
      {
        id: 'alb_mother',
        name: 'Mother',
        year: 2021,
        tracks: [
          { name: 'Don’t Let Me Fall', durSec: 222 },
          { name: 'Promises', durSec: 237 },
          { name: 'Heart Full of Love', durSec: 218 },
          { name: '23', durSec: 315 },
        ],
      },
      {
        id: 'alb_heaven',
        name: 'Heaven',
        year: 2023,
        tracks: [
          { name: 'Self', durSec: 244 },
          { name: 'Airplane', durSec: 265 },
          { name: 'Golden Child (Jealous)', durSec: 211 },
        ],
      },
    ],
  },
  {
    id: 'art_alvvays',
    name: 'Alvvays',
    genres: ['dream pop', 'shoegaze', 'indie rock'],
    obscurity: 49,
    era: '2020s',
    weight: 8,
    albums: [
      {
        id: 'alb_bluerev',
        name: 'Blue Rev',
        year: 2022,
        tracks: [
          { name: 'Pharmacist', durSec: 124 },
          { name: 'Easy On Your Own?', durSec: 174 },
          { name: 'After The Earthquake', durSec: 185 },
          { name: 'Belinda Says', durSec: 164 },
          { name: 'Very Online Guy', durSec: 142 },
        ],
      },
    ],
  },
  {
    id: 'art_nujabes',
    name: 'Nujabes',
    genres: ['lo-fi', 'hip-hop', 'jazz'],
    obscurity: 46,
    era: '2000s',
    weight: 7,
    albums: [
      {
        id: 'alb_modal',
        name: 'Modal Soul',
        year: 2005,
        tracks: [
          { name: 'Feather', durSec: 175 },
          { name: 'Luv(sic.) pt3', durSec: 336 },
          { name: 'Reflection Eternal', durSec: 257 },
          { name: 'Horizon', durSec: 440 },
        ],
      },
    ],
  },
  {
    id: 'art_floatingpoints',
    name: 'Floating Points',
    genres: ['electronic', 'jazz', 'ambient'],
    obscurity: 64,
    era: '2020s',
    weight: 7,
    albums: [
      {
        id: 'alb_promises',
        name: 'Promises',
        year: 2021,
        tracks: [
          { name: 'Movement 1', durSec: 384 },
          { name: 'Movement 6', durSec: 530 },
          { name: 'Birth4000', durSec: 286 },
          { name: 'Key103', durSec: 375 },
        ],
      },
    ],
  },
  {
    id: 'art_bigthief',
    name: 'Big Thief',
    genres: ['indie folk', 'indie rock'],
    obscurity: 38,
    era: '2020s',
    weight: 7,
    albums: [
      {
        id: 'alb_dragon',
        name: 'Dragon New Warm Mountain I Believe in You',
        year: 2022,
        tracks: [
          { name: 'Simulation Swarm', durSec: 252 },
          { name: 'Change', durSec: 295 },
          { name: 'Spud Infinity', durSec: 334 },
          { name: 'Certainty', durSec: 184 },
        ],
      },
    ],
  },
  {
    id: 'art_kendrick',
    name: 'Kendrick Lamar',
    genres: ['hip-hop', 'jazz'],
    obscurity: 10,
    era: '2010s',
    weight: 7,
    albums: [
      {
        id: 'alb_tpab',
        name: 'To Pimp a Butterfly',
        year: 2015,
        tracks: [
          { name: 'Wesley’s Theory', durSec: 287 },
          { name: 'King Kunta', durSec: 234 },
          { name: 'Alright', durSec: 219 },
          { name: 'How Much a Dollar Cost', durSec: 261 },
        ],
      },
    ],
  },
  {
    id: 'art_menitrust',
    name: 'Men I Trust',
    genres: ['dream pop', 'indie rock', 'synth-pop'],
    obscurity: 36,
    era: '2010s',
    weight: 6,
    albums: [
      {
        id: 'alb_onclejazz',
        name: 'Oncle Jazz',
        year: 2019,
        tracks: [
          { name: 'Show Me How', durSec: 215 },
          { name: 'Tailwhip', durSec: 225 },
          { name: 'Numb', durSec: 218 },
          { name: 'Norton Commander', durSec: 185 },
        ],
      },
    ],
  },
  {
    id: 'art_caribou',
    name: 'Caribou',
    genres: ['electronic', 'house', 'synth-pop'],
    obscurity: 48,
    era: '2010s',
    weight: 6,
    albums: [
      {
        id: 'alb_ourlove',
        name: 'Our Love',
        year: 2014,
        tracks: [
          { name: 'Can’t Do Without You', durSec: 236 },
          { name: 'Silver', durSec: 316 },
          { name: 'Honey', durSec: 271 },
          { name: 'Broke My Heart', durSec: 162 },
        ],
      },
    ],
  },
  {
    id: 'art_yussef',
    name: 'Yussef Dayes',
    genres: ['jazz', 'funk', 'afrobeat'],
    obscurity: 66,
    era: '2020s',
    weight: 6,
    albums: [
      {
        id: 'alb_blackclassical',
        name: 'Black Classical Music',
        year: 2023,
        tracks: [
          { name: 'Black Classical Music', durSec: 318 },
          { name: 'Rust', durSec: 284 },
          { name: 'Tioga Pass', durSec: 238 },
          { name: 'Marching Band', durSec: 245 },
        ],
      },
    ],
  },
  {
    id: 'art_talkingheads',
    name: 'Talking Heads',
    genres: ['post-punk', 'funk', 'alternative'],
    obscurity: 18,
    era: '1980s',
    weight: 6,
    albums: [
      {
        id: 'alb_remain',
        name: 'Remain in Light',
        year: 1980,
        tracks: [
          { name: 'Born Under Punches', durSec: 349 },
          { name: 'Once in a Lifetime', durSec: 259 },
          { name: 'This Must Be the Place', durSec: 296 },
          { name: 'Crosseyed and Painless', durSec: 288 },
        ],
      },
    ],
  },
  {
    id: 'art_brianeno',
    name: 'Brian Eno',
    genres: ['ambient', 'electronic'],
    obscurity: 58,
    era: '1970s',
    weight: 5,
    albums: [
      {
        id: 'alb_airports',
        name: 'Ambient 1: Music for Airports',
        year: 1978,
        tracks: [
          { name: '1/1', durSec: 1040 },
          { name: '2/1', durSec: 534 },
          { name: 'An Ending (Ascent)', durSec: 264 },
        ],
      },
    ],
  },
  {
    id: 'art_beachhouse',
    name: 'Beach House',
    genres: ['dream pop', 'shoegaze'],
    obscurity: 28,
    era: '2010s',
    weight: 5,
    peakYear: 2023, // Forgotten obsession from 2023
    albums: [
      {
        id: 'alb_bloom',
        name: 'Bloom',
        year: 2012,
        tracks: [
          { name: 'Myth', durSec: 258 },
          { name: 'Lazuli', durSec: 302 },
          { name: 'Space Song', durSec: 320 },
          { name: 'Silver Soul', durSec: 298 },
        ],
      },
    ],
  },
  {
    id: 'art_fela',
    name: 'Fela Kuti',
    genres: ['afrobeat', 'jazz', 'funk'],
    obscurity: 72,
    era: '1970s',
    weight: 4,
    albums: [
      {
        id: 'alb_zombie',
        name: 'Zombie',
        year: 1976,
        tracks: [
          { name: 'Zombie', durSec: 745 },
          { name: 'Water No Get Enemy', durSec: 590 },
          { name: 'Expensive Shit', durSec: 792 },
        ],
      },
    ],
  },
  {
    id: 'art_stereolab',
    name: 'Stereolab',
    genres: ['krautrock', 'post-punk', 'synth-pop'],
    obscurity: 78,
    era: '1990s',
    weight: 4,
    albums: [
      {
        id: 'alb_dots',
        name: 'Dots and Loops',
        year: 1997,
        tracks: [
          { name: 'Brakhage', durSec: 330 },
          { name: 'Miss Modular', durSec: 269 },
          { name: 'The Flower Called Nowhere', durSec: 295 },
        ],
      },
    ],
  },
  {
    id: 'art_hiroshi',
    name: 'Hiroshi Yoshimura',
    genres: ['ambient', 'electronic'],
    obscurity: 86,
    era: '1980s',
    weight: 4,
    albums: [
      {
        id: 'alb_green',
        name: 'GREEN',
        year: 1986,
        tracks: [
          { name: 'Creek', durSec: 302 },
          { name: 'Feel', durSec: 284 },
          { name: 'Green', durSec: 318 },
        ],
      },
    ],
  },
  {
    id: 'art_can',
    name: 'CAN',
    genres: ['krautrock', 'post-punk'],
    obscurity: 84,
    era: '1970s',
    weight: 3,
    albums: [
      {
        id: 'alb_ege',
        name: 'Ege Bamyasi',
        year: 1972,
        tracks: [
          { name: 'Vitamin C', durSec: 214 },
          { name: 'Sing Swan Song', durSec: 289 },
          { name: 'I’m So Green', durSec: 183 },
        ],
      },
    ],
  },
  {
    id: 'art_arthurrussell',
    name: 'Arthur Russell',
    genres: ['ambient', 'folk', 'electronic'],
    obscurity: 91,
    era: '1980s',
    weight: 3,
    albums: [
      {
        id: 'alb_worldofecho',
        name: 'World of Echo',
        year: 1986,
        tracks: [
          { name: 'A Little Lost', durSec: 199 },
          { name: 'This Is How We Walk on the Moon', durSec: 287 },
          { name: 'Soon-To-Be Innocent Fun', durSec: 576 },
        ],
      },
    ],
  },
  {
    id: 'art_midairthief',
    name: 'Mid-Air Thief',
    genres: ['indie folk', 'shoegaze', 'electronic'],
    obscurity: 93,
    era: '2010s',
    weight: 2,
    albums: [
      {
        id: 'alb_crumbling',
        name: 'Crumbling',
        year: 2018,
        tracks: [
          { name: 'Why?', durSec: 332 },
          { name: 'These Chains', durSec: 325 },
          { name: 'Crumbling Together', durSec: 468 },
        ],
      },
    ],
  },
  // Dormant followed artists (0 recent plays for hygiene audit)
  {
    id: 'art_static_echo',
    name: 'Velvet Signal',
    genres: ['synth-pop', 'pop'],
    obscurity: 55,
    era: '2010s',
    weight: 0,
    dormant: true,
    albums: [
      {
        id: 'alb_velvet',
        name: 'Neon Static (Archive)',
        year: 2016,
        tracks: [
          { name: 'Mirror Highway', durSec: 210 },
          { name: 'Glass Reception', durSec: 195 },
        ],
      },
    ],
  },
  {
    id: 'art_old_circuit',
    name: 'Monochrome Harbor',
    genres: ['alternative', 'indie rock'],
    obscurity: 74,
    era: '2010s',
    weight: 0,
    dormant: true,
    albums: [
      {
        id: 'alb_harbor',
        name: 'Low Tide Recordings',
        year: 2017,
        tracks: [
          { name: 'Pier Seven', durSec: 224 },
          { name: 'Foghorn Echo', durSec: 248 },
        ],
      },
    ],
  },
];

interface ShowBlueprint {
  id: string;
  name: string;
  publisher: string;
  category: string;
  description: string;
  avgMin: number;
  lastRelease: string; // ISO date
  dormant?: boolean;
  weight: number;
  episodes: { name: string; durMin: number; daysAgo: number; state: 'done' | 'mid' | 'abandoned_early' | 'abandoned_late' | 'unplayed' }[];
}

const SHOW_BLUEPRINTS: ShowBlueprint[] = [
  {
    id: 'show_99pi',
    name: '99% Invisible',
    publisher: 'SiriusXM Podcasts',
    category: 'Design & Architecture',
    description: 'Design is everywhere in our lives, perhaps most importantly in the places where we’ve just stopped noticing.',
    avgMin: 38,
    lastRelease: '2026-12-10',
    weight: 14,
    episodes: [
      { name: 'The Sound of Acoustic Tiles', durMin: 39, daysAgo: 5, state: 'unplayed' },
      { name: 'Subway Wayfinding After Dark', durMin: 42, daysAgo: 12, state: 'mid' },
      { name: 'Modular Record Stores of Tokyo', durMin: 36, daysAgo: 19, state: 'done' },
      { name: 'Paper Maps That Never Fold Wrong', durMin: 44, daysAgo: 33, state: 'done' },
      { name: 'Brutalist Bus Shelters', durMin: 34, daysAgo: 210, state: 'unplayed' },
    ],
  },
  {
    id: 'show_songexploder',
    name: 'Song Exploder',
    publisher: 'Radiotopia',
    category: 'Music Breakdown',
    description: 'Musicians take apart their songs, and piece by piece, tell the story of how they were made.',
    avgMin: 24,
    lastRelease: '2026-12-08',
    weight: 13,
    episodes: [
      { name: 'Khruangbin — May Ninth', durMin: 23, daysAgo: 7, state: 'unplayed' },
      { name: 'Alvvays — Pharmacist', durMin: 21, daysAgo: 21, state: 'done' },
      { name: 'Four Tet — Three Drums', durMin: 26, daysAgo: 40, state: 'mid' },
      { name: 'Big Thief — Simulation Swarm', durMin: 25, daysAgo: 195, state: 'abandoned_late' },
    ],
  },
  {
    id: 'show_acquired',
    name: 'Acquired',
    publisher: 'Ben Gilbert & David Rosenthal',
    category: 'Business & Tech History',
    description: 'Every company has a story. Deep-dive narratives into the world’s defining companies.',
    avgMin: 168,
    lastRelease: '2026-12-01',
    weight: 10,
    episodes: [
      { name: 'Sony & The Walkman Decade', durMin: 185, daysAgo: 14, state: 'mid' },
      { name: 'Nintendo: From Hanafuda to Switch', durMin: 164, daysAgo: 55, state: 'done' },
      { name: 'TSMC: The Foundry Epoch', durMin: 192, daysAgo: 120, state: 'abandoned_early' },
    ],
  },
  {
    id: 'show_search_engine',
    name: 'Search Engine',
    publisher: 'PJ Vogt',
    category: 'Culture & Tech',
    description: 'Trying to make sense of the world, one question at a time.',
    avgMin: 46,
    lastRelease: '2026-12-11',
    weight: 11,
    episodes: [
      { name: 'Why Are Concert Tickets So Weird Now?', durMin: 48, daysAgo: 4, state: 'unplayed' },
      { name: 'Who Still Presses Cassette Tapes?', durMin: 41, daysAgo: 18, state: 'done' },
      { name: 'The Algorithmic Cafe Soundscape', durMin: 52, daysAgo: 35, state: 'abandoned_late' },
    ],
  },
  {
    id: 'show_hardfork',
    name: 'Hard Fork',
    publisher: 'The New York Times',
    category: 'Technology',
    description: 'Weekly dispatch from the rapidly changing frontier of software and AI.',
    avgMin: 58,
    lastRelease: '2026-12-12',
    weight: 10,
    episodes: [
      { name: 'Local-First Software Returns', durMin: 56, daysAgo: 3, state: 'unplayed' },
      { name: 'Open Weights & Indie Devices', durMin: 61, daysAgo: 10, state: 'mid' },
      { name: 'Browser Wars Reborn', durMin: 54, daysAgo: 24, state: 'done' },
      { name: 'Summer Hardware Roundup', durMin: 63, daysAgo: 225, state: 'unplayed' },
    ],
  },
  {
    id: 'show_ologies',
    name: 'Ologies with Alie Ward',
    publisher: 'Alie Ward',
    category: 'Science',
    description: 'Ask smart people stupid questions across every branch of science.',
    avgMin: 64,
    lastRelease: '2026-12-09',
    weight: 9,
    episodes: [
      { name: 'Psychoacoustics (SOUND PERCEPTION)', durMin: 68, daysAgo: 6, state: 'unplayed' },
      { name: 'Dendrochronology (TREE RINGS)', durMin: 62, daysAgo: 28, state: 'done' },
      { name: 'Mycology Part 2 (FUNGI)', durMin: 71, daysAgo: 205, state: 'abandoned_early' },
    ],
  },
  {
    id: 'show_daily',
    name: 'The Daily',
    publisher: 'The New York Times',
    category: 'News',
    description: 'Twenty minutes a day, five days a week, driven by the world’s best journalists.',
    avgMin: 24,
    lastRelease: '2026-12-15',
    weight: 12,
    episodes: [
      { name: 'Tuesday Morning Briefing: Transit Overhaul', durMin: 22, daysAgo: 0, state: 'unplayed' },
      { name: 'Monday Briefing: Winter Grid Resilience', durMin: 25, daysAgo: 1, state: 'done' },
      { name: 'Friday Roundtable: Year in Culture', durMin: 29, daysAgo: 4, state: 'done' },
      { name: 'Spring Archive: Streaming Royalties', durMin: 24, daysAgo: 240, state: 'abandoned_late' },
    ],
  },
  {
    id: 'show_darknet',
    name: 'Darknet Diaries',
    publisher: 'Jack Rhysider',
    category: 'Security & True Tech',
    description: 'True stories from the dark side of the Internet.',
    avgMin: 56,
    lastRelease: '2026-11-28',
    weight: 8,
    episodes: [
      { name: 'Ep 164: The Firmware Heist', durMin: 59, daysAgo: 17, state: 'unplayed' },
      { name: 'Ep 163: Rooftop Antennas', durMin: 52, daysAgo: 47, state: 'done' },
      { name: 'Ep 159: Ghost Router', durMin: 64, daysAgo: 198, state: 'abandoned_early' },
    ],
  },
  {
    id: 'show_decoder',
    name: 'Decoder with Nilay Patel',
    publisher: 'The Verge',
    category: 'Technology & Media',
    description: 'Big ideas and hard decisions with leaders shaping technology and culture.',
    avgMin: 62,
    lastRelease: '2026-12-07',
    weight: 7,
    episodes: [
      { name: 'How Independent Labels Survive Streaming', durMin: 65, daysAgo: 8, state: 'mid' },
      { name: 'Designing Calm Hardware', durMin: 58, daysAgo: 31, state: 'done' },
      { name: 'The Future of Public Radio Feeds', durMin: 60, daysAgo: 215, state: 'unplayed' },
    ],
  },
  {
    id: 'show_switchedonpop',
    name: 'Switched on Pop',
    publisher: 'Vox Media',
    category: 'Music Theory',
    description: 'Musicologist Nate Sloan and songwriter Charlie Harding unpack how pop really works.',
    avgMin: 42,
    lastRelease: '2026-12-04',
    weight: 7,
    episodes: [
      { name: 'Why Odd Time Signatures Feel Hypnotic', durMin: 44, daysAgo: 11, state: 'unplayed' },
      { name: 'The Return of Analog Tape Saturation', durMin: 39, daysAgo: 26, state: 'done' },
      { name: 'Chords of Nostalgia', durMin: 47, daysAgo: 190, state: 'abandoned_late' },
    ],
  },
  {
    id: 'show_syntax',
    name: 'Syntax — Tasty Web Dev Treats',
    publisher: 'Wes Bos & Scott Tolinski',
    category: 'Software Engineering',
    description: 'Full-stack web development, CSS craft, TypeScript, and modern browser APIs.',
    avgMin: 35,
    lastRelease: '2026-12-13',
    weight: 8,
    episodes: [
      { name: 'Vanilla CSS Patterns That Beat Frameworks', durMin: 32, daysAgo: 2, state: 'unplayed' },
      { name: 'IndexedDB & Web Workers Deep Dive', durMin: 37, daysAgo: 9, state: 'mid' },
      { name: 'Static Site Deploys Done Right', durMin: 28, daysAgo: 20, state: 'done' },
    ],
  },
  {
    id: 'show_fallofciv',
    name: 'Fall of Civilizations',
    publisher: 'Paul Cooper',
    category: 'History',
    description: 'Each episode examines a civilization that rose to glory and explores why it collapsed.',
    avgMin: 145,
    lastRelease: '2026-10-14',
    weight: 5,
    episodes: [
      { name: 'The Nabataeans — Masters of the Desert', durMin: 152, daysAgo: 62, state: 'mid' },
      { name: 'Carthage — Empire of the Sea', durMin: 178, daysAgo: 260, state: 'abandoned_early' },
    ],
  },
  // Dormant shows (no release in > 6 months)
  {
    id: 'show_replyall',
    name: 'Reply All (Archive)',
    publisher: 'Gimlet',
    category: 'Internet Culture',
    description: 'A show about the internet — concluded archive feed.',
    avgMin: 48,
    lastRelease: '2022-06-23',
    dormant: true,
    weight: 1,
    episodes: [
      { name: '#158 The Case of the Missing Hit', durMin: 52, daysAgo: 280, state: 'done' },
      { name: '#102 Long Distance', durMin: 49, daysAgo: 310, state: 'unplayed' },
    ],
  },
  {
    id: 'show_heavyweight',
    name: 'Heavyweight (Hiatus Feed)',
    publisher: 'Jonathan Goldstein',
    category: 'Storytelling',
    description: 'Going back to the moment everything changed.',
    avgMin: 44,
    lastRelease: '2025-11-18',
    dormant: true,
    weight: 2,
    episodes: [
      { name: '#56 Gregor Revisited', durMin: 41, daysAgo: 290, state: 'unplayed' },
      { name: '#52 Lenny', durMin: 46, daysAgo: 340, state: 'done' },
    ],
  },
  {
    id: 'show_tapenotes',
    name: 'Tape Notes (Dormant Mirror)',
    publisher: 'John Kennedy',
    category: 'Production',
    description: 'Producers and artists reconnecting over studio stems.',
    avgMin: 74,
    lastRelease: '2025-08-05',
    dormant: true,
    weight: 1,
    episodes: [
      { name: 'TN112: Analog Drum Rooms', durMin: 78, daysAgo: 320, state: 'abandoned_early' },
    ],
  },
  {
    id: 'show_fieldnotes',
    name: 'Field Recordings Weekly',
    publisher: 'Soundscape Collective',
    category: 'Audio Documentary',
    description: 'Ambient urban and natural recordings from around the Pacific Northwest.',
    avgMin: 19,
    lastRelease: '2025-05-12',
    dormant: true,
    weight: 1,
    episodes: [
      { name: 'Rain on Granville Street', durMin: 18, daysAgo: 230, state: 'unplayed' },
      { name: 'Ferry Crossing at Dawn', durMin: 21, daysAgo: 270, state: 'abandoned_late' },
    ],
  },
];

const ANCHOR_DATE = new Date('2026-12-15T18:00:00Z');

function isoDaysAgo(days: number, hourUtc = 14, minute = 0): string {
  const ms = ANCHOR_DATE.getTime() - days * 86_400_000;
  const d = new Date(ms);
  d.setUTCHours(hourUtc, minute, 0, 0);
  return d.toISOString();
}

export function buildDemoDataset(): DemoDataset {
  const rng = createPrng(20261215);

  const profile: UserProfile = {
    accountId: 'demo_brett_tape',
    displayName: 'Brett (Demo Tape)',
    country: 'CA',
    product: 'premium',
    externalUrl: 'https://open.spotify.com/',
  };

  const artists: Artist[] = [];
  const albums: Album[] = [];
  const baseTracks: Track[] = [];
  const artistWeightMap = new Map<string, number>();

  let trackSeq = 1;
  for (const bp of ARTIST_BLUEPRINTS) {
    artists.push({
      id: bp.id,
      uri: `spotify:artist:${bp.id}`,
      name: bp.name,
      genres: bp.genres,
      followed: true,
      followedAt: isoDaysAgo(bp.dormant ? 980 : Math.floor(120 + rng() * 900)),
      era: bp.era,
      obscurityHint: bp.obscurity,
      spotifyUrl: `https://open.spotify.com/artist/${bp.id}`,
    });
    artistWeightMap.set(bp.id, bp.weight);

    for (const alb of bp.albums) {
      albums.push({
        id: alb.id,
        uri: `spotify:album:${alb.id}`,
        name: alb.name,
        artistId: bp.id,
        artistName: bp.name,
        releaseYear: alb.year,
        totalTracks: alb.tracks.length + 5,
        saved: albums.length < 18,
        addedAt: isoDaysAgo(Math.floor(40 + rng() * 1100)),
        genres: bp.genres,
        spotifyUrl: `https://open.spotify.com/album/${alb.id}`,
      });

      for (const tr of alb.tracks) {
        const id = `trk_${String(trackSeq).padStart(4, '0')}`;
        const isrc = `USRC${String(alb.year).slice(-2)}${String(trackSeq).padStart(6, '0')}`;
        baseTracks.push({
          id,
          uri: `spotify:track:${id}`,
          name: tr.name,
          artistIds: [bp.id],
          artistNames: [bp.name],
          albumId: alb.id,
          albumName: alb.name,
          releaseYear: alb.year,
          durationMs: tr.durSec * 1000,
          isrc,
          genres: bp.genres,
          addedAt: isoDaysAgo(Math.floor(15 + rng() * 1350)),
          explicit: false,
          isLocal: false,
          isAvailable: true,
          spotifyUrl: `https://open.spotify.com/track/${id}`,
          obscurityHint: bp.obscurity,
        });
        trackSeq++;
      }
    }
  }

  // Expand catalog to 230+ Liked Songs with realistic messy-library artifacts:
  // 1) Extra deep-cut tracks across artists
  const extraTitles = [
    'Tape Loop', 'Warm Static', 'Subway Reverie', 'Night Ferry', 'Copper Wire', 'Cedar Rain',
    'Vinyl Dust', 'Soft Focus', 'Harbor Mist', 'Morning Espresso', 'Glass House', 'West Coast Drift',
    'Analog Heart', 'Paper Lantern', 'Quiet Street', 'Evening Commute', 'Solstice', 'Tidepool',
    'Silver Needle', 'Blue Hour', 'Signal Path', 'Low Ceiling', 'Autumn Window', 'Side B',
  ];
  const likedTracks: Track[] = [...baseTracks];
  let extraCounter = 0;
  for (let i = 0; i < 120; i++) {
    const bp = ARTIST_BLUEPRINTS[i % (ARTIST_BLUEPRINTS.length - 2)]!;
    const alb = bp.albums[0]!;
    const title = `${extraTitles[i % extraTitles.length]!} ${Math.floor(i / extraTitles.length) + 1}`;
    const id = `trk_ext_${String(++extraCounter).padStart(3, '0')}`;
    const isStale = i >= 85; // 35 stale/unplayed tracks added > 2 years ago
    likedTracks.push({
      id,
      uri: `spotify:track:${id}`,
      name: title,
      artistIds: [bp.id],
      artistNames: [bp.name],
      albumId: alb.id,
      albumName: alb.name,
      releaseYear: alb.year,
      durationMs: Math.round((170 + rng() * 190) * 1000),
      isrc: `CAEX${String(alb.year).slice(-2)}${String(extraCounter).padStart(6, '0')}`,
      genres: bp.genres,
      addedAt: isoDaysAgo(isStale ? Math.floor(520 + rng() * 820) : Math.floor(20 + rng() * 480)),
      isAvailable: i < 114, // 6 unavailable / region-locked tracks
      spotifyUrl: `https://open.spotify.com/track/${id}`,
      obscurityHint: Math.min(96, bp.obscurity + (i % 15)),
    });
  }

  // 2) Deliberate ISRC duplicates (same recording on Deluxe / Compilation edition)
  const isrcSourceIndices = [0, 5, 11, 16, 22, 27];
  isrcSourceIndices.forEach((srcIdx, idx) => {
    const src = baseTracks[srcIdx]!;
    const id = `trk_isrc_dup_${idx + 1}`;
    likedTracks.push({
      ...src,
      id,
      uri: `spotify:track:${id}`,
      albumId: `${src.albumId}_deluxe`,
      albumName: `${src.albumName} (Deluxe Edition)`,
      addedAt: isoDaysAgo(210 + idx * 45),
      spotifyUrl: `https://open.spotify.com/track/${id}`,
    });
  });

  // 3) Deliberate Fuzzy duplicates ((Remastered) / (Radio Edit) with different ISRC)
  const fuzzySourceIndices = [2, 8, 14, 19, 25];
  fuzzySourceIndices.forEach((srcIdx, idx) => {
    const src = baseTracks[srcIdx]!;
    const id = `trk_fuzzy_dup_${idx + 1}`;
    const suffix = idx % 2 === 0 ? ' (2024 Remaster)' : ' - Radio Edit';
    likedTracks.push({
      ...src,
      id,
      uri: `spotify:track:${id}`,
      name: `${src.name}${suffix}`,
      isrc: `FZZY24${String(idx + 1).padStart(6, '0')}`,
      albumName: `${src.albumName} (Anniversary)`,
      addedAt: isoDaysAgo(310 + idx * 30),
      spotifyUrl: `https://open.spotify.com/track/${id}`,
    });
  });

  // 4) High-skip yet liked tracks (flagged in Analytics "Most Skipped Yet Liked")
  const highSkipIds = new Set<string>(
    likedTracks.slice(90, 98).map((t) => t.id),
  );

  // Build Followed Shows & 48 Saved Episodes
  const shows: Show[] = [];
  const savedEpisodes: Episode[] = [];
  let epCounter = 1;
  for (const sbp of SHOW_BLUEPRINTS) {
    shows.push({
      id: sbp.id,
      uri: `spotify:show:${sbp.id}`,
      name: sbp.name,
      publisher: sbp.publisher,
      category: sbp.category,
      description: sbp.description,
      totalEpisodes: 60 + Math.floor(rng() * 240),
      lastReleaseDate: `${sbp.lastRelease}T12:00:00Z`,
      followed: true,
      avgEpisodeMin: sbp.avgMin,
      spotifyUrl: `https://open.spotify.com/show/${sbp.id}`,
    });

    for (const ep of sbp.episodes) {
      const id = `ep_${String(epCounter++).padStart(3, '0')}`;
      const durationMs = ep.durMin * 60_000;
      let resumePositionMs = 0;
      let fullyPlayed = false;
      if (ep.state === 'done') {
        fullyPlayed = true;
        resumePositionMs = durationMs;
      } else if (ep.state === 'mid') {
        resumePositionMs = Math.round(durationMs * (0.35 + rng() * 0.35));
      } else if (ep.state === 'abandoned_early') {
        resumePositionMs = Math.round(durationMs * (0.04 + rng() * 0.04));
      } else if (ep.state === 'abandoned_late') {
        resumePositionMs = Math.round(durationMs * (0.92 + rng() * 0.05));
      }
      savedEpisodes.push({
        id,
        uri: `spotify:episode:${id}`,
        name: ep.name,
        showId: sbp.id,
        showName: sbp.name,
        publisher: sbp.publisher,
        description: `${sbp.name}: ${ep.name} — deep dive episode.`,
        releaseDate: isoDaysAgo(ep.daysAgo, 11, 0),
        addedAt: isoDaysAgo(Math.max(0, ep.daysAgo - 1), 16, 0),
        durationMs,
        resumePoint: {
          fullyPlayed,
          resumePositionMs,
        },
        saved: true,
        spotifyUrl: `https://open.spotify.com/episode/${id}`,
      });
    }
  }

  // Ensure exactly 48 saved episodes
  while (savedEpisodes.length < 48) {
    const sbp = SHOW_BLUEPRINTS[savedEpisodes.length % 10]!;
    const id = `ep_${String(epCounter++).padStart(3, '0')}`;
    const durMs = (20 + (savedEpisodes.length % 4) * 12) * 60_000;
    const isOld = savedEpisodes.length % 3 === 0;
    savedEpisodes.push({
      id,
      uri: `spotify:episode:${id}`,
      name: `${sbp.name} Mailbag #${savedEpisodes.length}`,
      showId: sbp.id,
      showName: sbp.name,
      publisher: sbp.publisher,
      description: 'Listener Q&A and studio notes.',
      releaseDate: isoDaysAgo(isOld ? 240 : 15, 11, 0),
      addedAt: isoDaysAgo(isOld ? 235 : 14, 15, 0),
      durationMs: durMs,
      resumePoint: {
        fullyPlayed: savedEpisodes.length % 4 === 0,
        resumePositionMs: savedEpisodes.length % 4 === 0 ? durMs : Math.round(durMs * 0.05),
      },
      saved: true,
      spotifyUrl: `https://open.spotify.com/episode/${id}`,
    });
  }

  // Build 12 Playlists (including read-only, mixed music+podcast, local files, exact/ISRC dupes)
  const makeTrackItem = (track: Track, idx: number, daysAgo: number): PlaylistItem => ({
    uid: `pi_${track.id}_${idx}`,
    itemType: 'track',
    uri: track.uri,
    addedAt: isoDaysAgo(daysAgo),
    addedBy: profile.accountId,
    isLocal: track.isLocal,
    track,
  });

  const makeEpItem = (ep: Episode, idx: number): PlaylistItem => ({
    uid: `pi_${ep.id}_${idx}`,
    itemType: 'episode',
    uri: ep.uri,
    addedAt: ep.addedAt ?? ep.releaseDate,
    addedBy: profile.accountId,
    episode: ep,
  });

  const localTrack: Track = {
    id: 'local_tape_demo',
    uri: 'spotify:local:Studio+Band:Basement+Tape:Warm+Rehearsal+Take:242',
    name: 'Warm Rehearsal Take (Local Tape)',
    artistIds: ['art_local'],
    artistNames: ['Studio Band'],
    albumId: 'alb_local',
    albumName: 'Basement Tape',
    releaseYear: 2024,
    durationMs: 242_000,
    genres: ['indie rock'],
    isLocal: true,
    isAvailable: true,
    spotifyUrl: 'https://open.spotify.com/',
  };

  const byGenre = (g: string) =>
    likedTracks.filter((t) => t.genres.includes(g) && t.isAvailable && !t.id.includes('dup'));

  const playlists: Playlist[] = [
    {
      id: 'pl_late_night',
      uri: 'spotify:playlist:pl_late_night',
      name: 'Late Night Vinyl & Tape',
      description: 'Warm analog grooves, ambient electronics, and nocturnal soul for post-10pm sessions.',
      ownerId: profile.accountId,
      ownerName: profile.displayName,
      collaborative: false,
      isPublic: true,
      readOnly: false,
      snapshotId: 'snap_ln_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_late_night',
      items: [
        ...byGenre('ambient').slice(0, 8),
        ...byGenre('neo-soul').slice(0, 8),
        ...byGenre('electronic').slice(0, 8),
        // Add intentional exact duplicate + ISRC duplicate for testing cleanup
        byGenre('ambient')[0]!,
        likedTracks.find((t) => t.id === 'trk_isrc_dup_1')!,
      ].map((t, i) => makeTrackItem(t, i, 40 + i * 7)),
    },
    {
      id: 'pl_morning_commute',
      uri: 'spotify:playlist:pl_morning_commute',
      name: 'Morning Commute (Mixed Feed)',
      description: 'Mixed podcast + crisp indie/funk tracks built for a 45-minute train ride.',
      ownerId: profile.accountId,
      ownerName: profile.displayName,
      collaborative: false,
      isPublic: false,
      readOnly: false,
      snapshotId: 'snap_mc_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_morning_commute',
      items: [
        makeEpItem(savedEpisodes[0]!, 0),
        ...byGenre('funk').slice(0, 6).map((t, i) => makeTrackItem(t, i + 1, 14 + i)),
        makeEpItem(savedEpisodes[5]!, 7),
        ...byGenre('indie rock').slice(0, 5).map((t, i) => makeTrackItem(t, i + 8, 22 + i)),
      ],
    },
    {
      id: 'pl_deep_focus',
      uri: 'spotify:playlist:pl_deep_focus',
      name: 'Deep Work: Zero Vocals',
      description: 'Instrumental jazz, krautrock, and ambient recordings with local studio stems.',
      ownerId: profile.accountId,
      ownerName: profile.displayName,
      collaborative: false,
      isPublic: true,
      readOnly: false,
      snapshotId: 'snap_df_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_deep_focus',
      items: [
        ...byGenre('jazz').slice(0, 9).map((t, i) => makeTrackItem(t, i, 90 + i * 5)),
        makeTrackItem(localTrack, 9, 60),
        ...byGenre('krautrock').slice(0, 5).map((t, i) => makeTrackItem(t, i + 10, 120 + i * 6)),
      ],
    },
    {
      id: 'pl_messy_dump',
      uri: 'spotify:playlist:pl_messy_dump',
      name: '2023–2026 Unsorted Dump',
      description: 'Everything dropped in hastily — duplicates, unavailable cuts, and stale tracks galore.',
      ownerId: profile.accountId,
      ownerName: profile.displayName,
      collaborative: false,
      isPublic: false,
      readOnly: false,
      snapshotId: 'snap_md_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_messy_dump',
      items: [
        ...baseTracks.slice(0, 14),
        baseTracks[0]!, // exact dupe
        baseTracks[2]!, // exact dupe
        likedTracks.find((t) => t.id === 'trk_isrc_dup_2')!,
        likedTracks.find((t) => t.id === 'trk_fuzzy_dup_1')!,
        likedTracks.find((t) => t.id === 'trk_fuzzy_dup_2')!,
        ...likedTracks.filter((t) => !t.isAvailable).slice(0, 4),
      ].map((t, i) => makeTrackItem(t, i, 200 + i * 12)),
    },
    {
      id: 'pl_sunday_coffee',
      uri: 'spotify:playlist:pl_sunday_coffee',
      name: 'Sunday Pour-Over',
      description: 'Acoustic indie folk, warm soul, and unhurried vocals.',
      ownerId: profile.accountId,
      ownerName: profile.displayName,
      collaborative: false,
      isPublic: true,
      readOnly: false,
      snapshotId: 'snap_sc_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_sunday_coffee',
      items: [
        ...byGenre('indie folk').slice(0, 10),
        ...byGenre('dream pop').slice(0, 6),
      ].map((t, i) => makeTrackItem(t, i, 35 + i * 9)),
    },
    {
      id: 'pl_running_160',
      uri: 'spotify:playlist:pl_running_160',
      name: 'Seawall Tempo Run',
      description: 'High-momentum house, post-punk, and afrobeat cuts.',
      ownerId: profile.accountId,
      ownerName: profile.displayName,
      collaborative: false,
      isPublic: true,
      readOnly: false,
      snapshotId: 'snap_sr_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_running_160',
      items: [
        ...byGenre('house').slice(0, 6),
        ...byGenre('post-punk').slice(0, 6),
        ...byGenre('afrobeat').slice(0, 4),
      ].map((t, i) => makeTrackItem(t, i, 55 + i * 6)),
    },
    {
      id: 'pl_editorial_ro',
      uri: 'spotify:playlist:pl_editorial_ro',
      name: 'Spotify Editorial: Modern Analog',
      description: 'Read-only followed playlist curated by Spotify — Soundcheck blocks direct edits and suggests cloning.',
      ownerId: 'spotify',
      ownerName: 'Spotify',
      collaborative: false,
      isPublic: true,
      readOnly: true,
      snapshotId: 'snap_ro_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_editorial_ro',
      items: baseTracks.slice(10, 24).map((t, i) => makeTrackItem(t, i, 30 + i * 4)),
    },
    {
      id: 'pl_crate_digging',
      uri: 'spotify:playlist:pl_crate_digging',
      name: '70s–80s Crate Digging',
      description: 'Pre-1990 essentials: Eno, Talking Heads, Fela Kuti, CAN, Yoshimura, Arthur Russell.',
      ownerId: profile.accountId,
      ownerName: profile.displayName,
      collaborative: false,
      isPublic: true,
      readOnly: false,
      snapshotId: 'snap_cd_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_crate_digging',
      items: baseTracks
        .filter((t) => t.releaseYear < 1990)
        .map((t, i) => makeTrackItem(t, i, 150 + i * 10)),
    },
    {
      id: 'pl_podcast_vault',
      uri: 'spotify:playlist:pl_podcast_vault',
      name: 'All-Timer Podcast Episodes',
      description: 'Favorite design, musicology, and tech history episodes worth re-listening.',
      ownerId: profile.accountId,
      ownerName: profile.displayName,
      collaborative: false,
      isPublic: true,
      readOnly: false,
      snapshotId: 'snap_pv_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_podcast_vault',
      items: savedEpisodes.slice(0, 10).map((ep, i) => makeEpItem(ep, i)),
    },
    {
      id: 'pl_shoegaze_rain',
      uri: 'spotify:playlist:pl_shoegaze_rain',
      name: 'Vancouver Rain & Shoegaze',
      description: 'Washed-out guitars and reverb for grey October afternoons.',
      ownerId: profile.accountId,
      ownerName: profile.displayName,
      collaborative: false,
      isPublic: true,
      readOnly: false,
      snapshotId: 'snap_vr_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_shoegaze_rain',
      items: [
        ...byGenre('shoegaze').slice(0, 10),
        ...byGenre('dream pop').slice(0, 6),
      ].map((t, i) => makeTrackItem(t, i, 70 + i * 7)),
    },
    {
      id: 'pl_dinner_party',
      uri: 'spotify:playlist:pl_dinner_party',
      name: 'Kitchen Counter Jazz & Soul',
      description: 'Warm, conversational dinner soundtrack.',
      ownerId: profile.accountId,
      ownerName: profile.displayName,
      collaborative: true,
      isPublic: false,
      readOnly: false,
      snapshotId: 'snap_dp_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_dinner_party',
      items: [
        ...byGenre('neo-soul').slice(0, 7),
        ...byGenre('jazz').slice(0, 7),
      ].map((t, i) => makeTrackItem(t, i, 45 + i * 8)),
    },
    {
      id: 'pl_2023_capsule',
      uri: 'spotify:playlist:pl_2023_capsule',
      name: 'Autumn 2023 Time Capsule',
      description: 'A snapshot of heavy rotation from late 2023.',
      ownerId: profile.accountId,
      ownerName: profile.displayName,
      collaborative: false,
      isPublic: false,
      readOnly: false,
      snapshotId: 'snap_tc_01',
      spotifyUrl: 'https://open.spotify.com/playlist/pl_2023_capsule',
      items: baseTracks.slice(8, 22).map((t, i) => makeTrackItem(t, i, 1080 + i * 5)),
    },
  ];

  // Generate 4,680 deterministic StreamEvents spanning Jan 2022 – Dec 15, 2026
  // ~78% music streams, ~22% podcast streams (by count; podcasts represent ~34% of listening time!)
  const streams: StreamEvent[] = [];
  const startMs = new Date('2022-01-01T00:00:00Z').getTime();
  const endMs = ANCHOR_DATE.getTime();
  const totalSpanDays = Math.floor((endMs - startMs) / 86_400_000);

  const playableTracks = likedTracks.filter(
    (t) =>
      t.isAvailable &&
      !t.id.includes('dup') &&
      !t.id.startsWith('trk_ext_09') &&
      !t.id.startsWith('trk_ext_10') &&
      !t.id.startsWith('trk_ext_11'),
  );
  const highSkipTrackList = likedTracks.filter((t) => highSkipIds.has(t.id));

  const platformsMusic: readonly { item: StreamEvent['platform']; weight: number }[] = [
    { item: 'macOS', weight: 36 },
    { item: 'iOS', weight: 34 },
    { item: 'Speaker', weight: 14 },
    { item: 'CarPlay', weight: 10 },
    { item: 'Web', weight: 6 },
  ];

  const platformsPodcast: readonly { item: StreamEvent['platform']; weight: number }[] = [
    { item: 'iOS', weight: 58 },
    { item: 'CarPlay', weight: 28 },
    { item: 'Speaker', weight: 9 },
    { item: 'macOS', weight: 5 },
  ];

  // Weighted hour distribution (Twilight / Late Evening music, Morning commute podcasts)
  const musicHourWeights = [
    4, 3, 1, 1, 0.5, 0.5, 1, 3, 5, 6, 6, 5, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 13, 8,
  ].map((weight, item) => ({ item, weight }));

  const podcastHourWeights = [
    0.5, 0.3, 0.2, 0.2, 0.2, 0.5, 3, 12, 18, 14, 7, 5, 7, 6, 4, 4, 7, 11, 8, 4, 3, 2, 1.5, 1,
  ].map((weight, item) => ({ item, weight }));

  // Build guaranteed recent 19-day streak ending today + a notable binge day
  const bingeDayOffset = 42;
  let evId = 1;

  for (let i = 0; i < 4680; i++) {
    let dayOffset: number;
    if (i < 95) {
      // Ensure continuous 21-day streak up to Dec 15, 2026
      dayOffset = i % 21;
    } else if (i < 135) {
      // Binge day (40 streams on one Saturday)
      dayOffset = bingeDayOffset;
    } else if (i < 1750) {
      // Bias slightly heavier in 2025-2026 for rich recent activity heatmap
      dayOffset = Math.floor(rng() * 365);
    } else {
      dayOffset = Math.floor(rng() * totalSpanDays);
    }

    const eventDate = new Date(endMs - dayOffset * 86_400_000);
    const year = eventDate.getUTCFullYear();
    const isPodcast = rng() < 0.19;

    const hour = isPodcast
      ? pickWeighted(podcastHourWeights, rng)
      : pickWeighted(musicHourWeights, rng);
    const minute = Math.floor(rng() * 60);
    eventDate.setUTCHours(hour, minute, Math.floor(rng() * 60), 0);

    if (isPodcast) {
      const showBp = pickWeighted(
        SHOW_BLUEPRINTS.filter((s) => !s.dormant || year < 2025).map((item) => ({
          item,
          weight: item.weight,
        })),
        rng,
      );
      const ep = pickOne(showBp.episodes, rng);
      const matchedSaved = savedEpisodes.find((e) => e.showId === showBp.id && e.name === ep.name);
      const durMs = ep.durMin * 60_000;
      const skipped = rng() < 0.11;
      const completionFactor = skipped ? 0.06 + rng() * 0.12 : 0.72 + rng() * 0.28;
      const msPlayed = Math.round(durMs * Math.min(1, completionFactor));

      streams.push({
        id: `ev_${String(evId++).padStart(5, '0')}`,
        ts: eventDate.toISOString(),
        msPlayed,
        contentType: 'podcast',
        uri: matchedSaved?.uri ?? `spotify:episode:${showBp.id}_${ep.name.length}`,
        episodeName: ep.name,
        showName: showBp.name,
        platform: pickWeighted(platformsPodcast, rng),
        reasonStart: 'clickrow',
        reasonEnd: skipped ? 'fwdbtn' : 'trackdone',
        shuffle: false,
        skipped,
        durationMs: durMs,
      });
    } else {
      // Pick music track, respecting 2023 Forgotten Obsessions (Phoebe Bridgers & Beach House heavy in 2023, rare in 2026)
      let track: Track;
      if (i % 43 === 0 && highSkipTrackList.length > 0) {
        // Inject repeated skips on specific liked tracks
        track = pickOne(highSkipTrackList, rng);
      } else {
        const weightedTracks = playableTracks.map((t) => {
          const aid = t.artistIds[0] ?? '';
          let w = artistWeightMap.get(aid) ?? 2;
          if ((aid === 'art_phoebe' || aid === 'art_beachhouse') && year === 2023) {
            w *= 4.5;
          } else if ((aid === 'art_phoebe' || aid === 'art_beachhouse') && year >= 2025) {
            w *= 0.12;
          }
          // Seasonal shift: more ambient/shoegaze in Oct-Feb, more funk/house in May-Aug
          const m = eventDate.getUTCMonth();
          if ((m >= 4 && m <= 7) && (t.genres.includes('funk') || t.genres.includes('house'))) {
            w *= 1.6;
          }
          if ((m >= 9 || m <= 1) && (t.genres.includes('ambient') || t.genres.includes('shoegaze'))) {
            w *= 1.6;
          }
          return { item: t, weight: w };
        });
        track = pickWeighted(weightedTracks, rng);
      }

      const isHighSkip = highSkipIds.has(track.id);
      const skipped = isHighSkip ? rng() < 0.78 : rng() < 0.14;
      const msPlayed = skipped
        ? Math.round(4_000 + rng() * 19_000)
        : Math.round(track.durationMs * (0.88 + rng() * 0.12));

      streams.push({
        id: `ev_${String(evId++).padStart(5, '0')}`,
        ts: eventDate.toISOString(),
        msPlayed,
        contentType: 'music',
        uri: track.uri,
        trackName: track.name,
        artistName: track.artistNames[0] ?? 'Unknown',
        albumName: track.albumName,
        platform: pickWeighted(platformsMusic, rng),
        reasonStart: hour < 10 ? 'playbtn' : 'trackdone',
        reasonEnd: skipped ? 'fwdbtn' : 'trackdone',
        shuffle: rng() < 0.34,
        skipped,
        durationMs: track.durationMs,
      });
    }
  }

  // Sort chronologically descending (newest first)
  streams.sort((a, b) => b.ts.localeCompare(a.ts));

  const inferences = [
    'indie-analog-enthusiast',
    'podcast-commuter-design-tech',
    'late-night-ambient-listener',
    'vinyl-and-hi-fi-culture',
    'musicology-and-production',
    'canadian-west-coast-indie',
  ];

  const defaultFolders: VirtualFolder[] = [
    { id: 'fld_daily', name: 'Daily Rotation', playlistIds: ['pl_late_night', 'pl_morning_commute', 'pl_deep_focus'] },
    { id: 'fld_moods', name: 'Mood & Weather', playlistIds: ['pl_sunday_coffee', 'pl_shoegaze_rain', 'pl_running_160'] },
    { id: 'fld_archive', name: 'Archive & Cleanup', playlistIds: ['pl_messy_dump', 'pl_2023_capsule', 'pl_crate_digging'] },
  ];

  return {
    profile,
    streams,
    library: {
      likedTracks,
      playlists,
      followedShows: shows,
      savedEpisodes,
      followedArtists: artists,
      savedAlbums: albums,
    },
    inferences,
    defaultFolders,
    defaultPinned: ['pl_late_night', 'pl_morning_commute', 'pl_messy_dump'],
  };
}
