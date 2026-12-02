// Entry of the open-world preview (openworld.html): the world data is downloaded first, then the preview starts
import { loadOpenWorld } from '../data/suwonUnified';

loadOpenWorld(__WORLD_VERSION__)
  .then(() => import('./preview'))
  .catch((err) => console.error(err));
