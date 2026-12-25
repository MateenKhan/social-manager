import type { SocialClient } from '../client/types';

/** What the host's client can do. The screens hide whatever depends on a missing ability. */
export interface Abilities {
  connect: boolean;
  disconnect: boolean;
  files: boolean;
  library: boolean;
  cancel: boolean;
  retime: boolean;
  edit: boolean;
  drafts: boolean;
  schedules: boolean;
  makeSchedules: boolean;
  editSchedules: boolean;
  deleteSchedules: boolean;
  orderSchedules: boolean;
  pages: boolean;
  activity: boolean;
  retry: boolean;
  confirm: boolean;
  notices: boolean;
}

export function abilitiesOf(client: SocialClient): Abilities {
  return {
    connect: !!client.connect,
    disconnect: !!client.disconnect,
    files: !!client.startFile,
    library: !!client.listFiles,
    cancel: !!client.cancelPost,
    retime: !!client.retimePost,
    edit: !!client.editPost,
    drafts: !!(client.listDrafts && client.saveDraft && client.removeDraft),
    schedules: !!client.listSchedules,
    makeSchedules: !!(client.listSchedules && client.createSchedule),
    editSchedules: !!client.editSchedule,
    deleteSchedules: !!client.deleteSchedule,
    orderSchedules: !!client.orderSchedule,
    pages: !!client.accountPage,
    activity: !!client.listActivity,
    retry: !!client.retryTarget,
    confirm: !!client.confirmTarget,
    notices: !!(client.notices && client.saveNotices),
  };
}
