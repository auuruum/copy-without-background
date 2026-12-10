export const MENU_PARENT = 'remove-background';
export const MENU_COPY = 'copy-without-background';
export const MENU_DOWNLOAD = 'download-without-background';

export type MenuAction = 'copy' | 'download';

export function menuAction(menuItemId: string | number): MenuAction | undefined {
  if (menuItemId === MENU_COPY) return 'copy';
  if (menuItemId === MENU_DOWNLOAD) return 'download';
  return undefined;
}
