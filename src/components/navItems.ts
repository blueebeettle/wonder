import {
  Bookmark,
  Compass,
  GitBranch,
  Home,
  Sparkles,
  User,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Shown in the mobile bottom bar. The rest stay reachable from the menu (secondary navigation). */
  primary: boolean;
}

/** Every destination, in sidebar order. The desktop sidebar and the mobile menu list all of them. */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Home', icon: Home, end: true, primary: true },
  { to: '/explore', label: 'Explore', icon: Compass, primary: true },
  { to: '/trails', label: 'My Trails', icon: GitBranch, primary: true },
  { to: '/saved', label: 'Saved', icon: Bookmark, primary: true },
  { to: '/challenges', label: 'Challenges', icon: Sparkles, primary: false },
  { to: '/profile', label: 'Profile', icon: User, primary: true },
];
