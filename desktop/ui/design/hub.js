import { installAtmosphere } from './atmosphere.js';
import { installWallpaper } from './wallpaper.js';
installAtmosphere('hub');
if (!new URLSearchParams(location.search).has('utility-overlay')) installWallpaper();
