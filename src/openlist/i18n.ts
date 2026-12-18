import type { AppLocale } from './types';

export interface I18nStrings {
  readonly appSubtitle: string;
  readonly navExplorer: string;
  readonly navMounts: string;
  readonly sidebarMountedDrives: string;
  readonly sidebarAllMounts: string;
  readonly sidebarQuickFilters: string;
  readonly sidebarStarred: string;
  readonly sidebarTags: string;
  readonly sidebarClearTag: string;
  readonly sidebarTotalStorage: string;
  readonly headerAiAssistant: string;
  readonly headerThemeLight: string;
  readonly headerThemeDark: string;
  readonly headerLangSwitchTitle: string;
  readonly searchPlaceholder: string;
  readonly viewList: string;
  readonly viewGrid: string;
  readonly sortBy: string;
  readonly sortName: string;
  readonly sortSize: string;
  readonly sortModified: string;
  readonly actionNewFolder: string;
  readonly actionNewNote: string;
  readonly actionImportFiles: string;
  readonly actionCopyPath: string;
  readonly actionUpDir: string;
  readonly actionResetFilter: string;
  readonly filterStarredOnly: string;
  readonly labelReadOnlyMount: string;
  readonly labelDisabledMount: string;
  readonly labelCachingOn: string;
  readonly labelReadOnly: string;
  readonly labelWritable: string;
  readonly labelActive: string;
  readonly labelDisabled: string;
  readonly labelFilesCount: (count: number) => string;
  readonly labelFoldersCount: (count: number) => string;
  readonly colName: string;
  readonly colMount: string;
  readonly colSize: string;
  readonly colModified: string;
  readonly colActions: string;
  readonly emptyFolderTitle: string;
  readonly emptyFolderHint: string;
  readonly dropOverlayTitle: string;
  readonly dropOverlayHint: string;
  readonly actionPreview: string;
  readonly actionRename: string;
  readonly actionMove: string;
  readonly actionDelete: string;
  readonly actionDownload: string;
  readonly actionStar: string;
  readonly actionUnstar: string;
  readonly actionDigestAi: string;
  readonly modalNewFolderTitle: string;
  readonly modalFolderNameLabel: string;
  readonly modalFolderNamePlaceholder: string;
  readonly modalTargetMountLabel: string;
  readonly modalNewNoteTitle: string;
  readonly modalNoteFileNameLabel: string;
  readonly modalNoteContentLabel: string;
  readonly modalRenameTitle: string;
  readonly modalMoveTitle: string;
  readonly modalDestinationLabel: string;
  readonly modalCancel: string;
  readonly modalConfirm: string;
  readonly modalCreate: string;
  readonly modalSave: string;
  readonly mountsTitle: string;
  readonly mountsSubtitle: string;
  readonly mountsAddButton: string;
  readonly mountsAddModalTitle: string;
  readonly mountsEditModalTitle: string;
  readonly mountsNameLabel: string;
  readonly mountsPathLabel: string;
  readonly mountsDriverLabel: string;
  readonly mountsEndpointLabel: string;
  readonly mountsQuotaGbLabel: string;
  readonly mountsCacheToggle: string;
  readonly mountsReadOnlyToggle: string;
  readonly mountsEnabledToggle: string;
  readonly mountsOpenDrive: string;
  readonly mountsEdit: string;
  readonly mountsDelete: string;
  readonly mountsUsedOf: (used: string, total: string) => string;
  readonly previewRendered: string;
  readonly previewRaw: string;
  readonly previewTable: string;
  readonly previewFormatted: string;
  readonly previewTagsLabel: string;
  readonly previewAddTagPlaceholder: string;
  readonly previewPlaySynth: string;
  readonly previewStopSynth: string;
  readonly previewAudioNoteHint: string;
  readonly aiDrawerTitle: string;
  readonly aiTabOrganizer: string;
  readonly aiTabDigest: string;
  readonly aiNotice: string;
  readonly aiSampleBtn: string;
  readonly aiPromptLabel: string;
  readonly aiPromptPlaceholder: string;
  readonly aiRunBtn: string;
  readonly aiStopBtn: string;
  readonly aiApplyBtn: string;
  readonly aiApplying: string;
  readonly aiAppliedDone: string;
  readonly aiMatchedFiles: string;
  readonly aiProposedMoves: string;
  readonly aiProposedTags: string;
  readonly aiSummaryDocPreview: string;
  readonly aiDigestSelectFiles: string;
  readonly aiDigestFocusLabel: string;
  readonly aiDigestFocusPlaceholder: string;
  readonly aiDigestRunBtn: string;
  readonly aiDigestSaveBtn: string;
  readonly aiDigestCopyBtn: string;
  readonly toastPathCopied: string;
  readonly toastImported: (count: number) => string;
  readonly toastFolderCreated: (name: string) => string;
  readonly toastRenamed: (name: string) => string;
  readonly toastMoved: (name: string) => string;
  readonly toastDeleted: (name: string) => string;
  readonly toastPlanApplied: (moves: number, tags: number, createdDoc: boolean) => string;
  readonly toastDigestSaved: (path: string) => string;
  readonly toastMountAdded: (name: string) => string;
  readonly toastMountRemoved: (name: string) => string;
  readonly toastReadOnlyBlocked: string;
}

export const I18N: Record<AppLocale, I18nStrings> = {
  en: {
    appSubtitle: 'Unified Multi-Storage File Explorer',
    navExplorer: 'File Explorer',
    navMounts: 'Storage Mounts',
    sidebarMountedDrives: 'Mounted Drives',
    sidebarAllMounts: 'All Mounts',
    sidebarQuickFilters: 'Quick Filters',
    sidebarStarred: 'Starred',
    sidebarTags: 'Tags',
    sidebarClearTag: 'Clear',
    sidebarTotalStorage: 'Total Storage Quota',
    headerAiAssistant: 'AI Organizer',
    headerThemeLight: 'Switch to Light Mode',
    headerThemeDark: 'Switch to Dark Mode',
    headerLangSwitchTitle: 'Switch between English and Chinese',
    searchPlaceholder: 'Search files, paths, tags, or content...',
    viewList: 'List Table',
    viewGrid: 'Thumbnail Grid',
    sortBy: 'Sort',
    sortName: 'Name',
    sortSize: 'Size',
    sortModified: 'Modified',
    actionNewFolder: 'New Folder',
    actionNewNote: 'New Markdown',
    actionImportFiles: 'Import Local',
    actionCopyPath: 'Copy Path',
    actionUpDir: 'Up',
    actionResetFilter: 'Reset filters',
    filterStarredOnly: 'Starred only',
    labelReadOnlyMount: 'Read-only mount — toggle Read-Only in Storage Mounts to modify files.',
    labelDisabledMount: 'This mount is currently disabled in Storage Mounts.',
    labelCachingOn: 'Cache On',
    labelReadOnly: 'Read-Only',
    labelWritable: 'Read / Write',
    labelActive: 'Active',
    labelDisabled: 'Disabled',
    labelFilesCount: (n) => `${n} ${n === 1 ? 'file' : 'files'}`,
    labelFoldersCount: (n) => `${n} ${n === 1 ? 'folder' : 'folders'}`,
    colName: 'Name',
    colMount: 'Mount',
    colSize: 'Size',
    colModified: 'Modified',
    colActions: 'Actions',
    emptyFolderTitle: 'No matching files or folders',
    emptyFolderHint: 'Drop local files here, create a folder, or clear your search filters.',
    dropOverlayTitle: 'Drop local files into OpenList',
    dropOverlayHint: 'Markdown, text, JSON, CSV, code, images, and audio stay strictly local.',
    actionPreview: 'Preview',
    actionRename: 'Rename',
    actionMove: 'Move',
    actionDelete: 'Delete',
    actionDownload: 'Download',
    actionStar: 'Star',
    actionUnstar: 'Unstar',
    actionDigestAi: 'AI Digest',
    modalNewFolderTitle: 'Create Folder',
    modalFolderNameLabel: 'Folder Name',
    modalFolderNamePlaceholder: 'e.g. invoices-2026',
    modalTargetMountLabel: 'Destination Mount',
    modalNewNoteTitle: 'New Markdown Document',
    modalNoteFileNameLabel: 'File Name',
    modalNoteContentLabel: 'Markdown Content',
    modalRenameTitle: 'Rename Item',
    modalMoveTitle: 'Move to Folder',
    modalDestinationLabel: 'Select Destination Folder',
    modalCancel: 'Cancel',
    modalConfirm: 'Confirm',
    modalCreate: 'Create',
    modalSave: 'Save',
    mountsTitle: 'Storage Mounts Manager',
    mountsSubtitle:
      'Configure virtual mount paths, driver metadata, storage quotas, cache policies, and read-only protection.',
    mountsAddButton: 'Add Storage Mount',
    mountsAddModalTitle: 'Add New Storage Mount',
    mountsEditModalTitle: 'Configure Storage Mount',
    mountsNameLabel: 'Mount Display Name',
    mountsPathLabel: 'Virtual Mount Path',
    mountsDriverLabel: 'Storage Driver',
    mountsEndpointLabel: 'Source / Bucket / Endpoint Label',
    mountsQuotaGbLabel: 'Quota Capacity (GB)',
    mountsCacheToggle: 'Metadata & Index Caching',
    mountsReadOnlyToggle: 'Read-Only Protection',
    mountsEnabledToggle: 'Mount Enabled',
    mountsOpenDrive: 'Browse Drive',
    mountsEdit: 'Configure',
    mountsDelete: 'Unmount',
    mountsUsedOf: (used, total) => `${used} / ${total}`,
    previewRendered: 'Rendered',
    previewRaw: 'Raw Source',
    previewTable: 'Table View',
    previewFormatted: 'Formatted',
    previewTagsLabel: 'Tags',
    previewAddTagPlaceholder: 'Add tag + Enter',
    previewPlaySynth: 'Play Audio Preview',
    previewStopSynth: 'Stop Preview',
    previewAudioNoteHint: 'Built-in local Web Audio preview for this starter voice memo.',
    aiDrawerTitle: 'AI Drive Organizer & Document Assistant',
    aiTabOrganizer: 'Smart Auto-Organizer',
    aiTabDigest: 'File / Folder Digest',
    aiNotice:
      'Runs on demand via your Nimi Runtime drive_assistant slot. Review proposed moves, tags, and summary files before applying.',
    aiSampleBtn: 'Load Sample Prompt',
    aiPromptLabel: 'Ask in natural language or describe how to organize your drives',
    aiPromptPlaceholder:
      'e.g. Organize all loose project notes and invoices into clean folders and tag them by topic...',
    aiRunBtn: 'Generate Plan',
    aiStopBtn: 'Stop',
    aiApplyBtn: 'Apply Plan & Save Summary to Drive',
    aiApplying: 'Applying...',
    aiAppliedDone: 'Plan Applied to Drive',
    aiMatchedFiles: 'Matched Files',
    aiProposedMoves: 'Proposed Folder Moves',
    aiProposedTags: 'Canonical Tag Updates',
    aiSummaryDocPreview: 'Generated Summary Index (.md)',
    aiDigestSelectFiles: 'Select Markdown, text, JSON, or CSV files to digest',
    aiDigestFocusLabel: 'Digest focus (optional)',
    aiDigestFocusPlaceholder: 'e.g. Extract Q2 deliverables, invoice totals, and key risks...',
    aiDigestRunBtn: 'Generate Digest',
    aiDigestSaveBtn: 'Save Digest to Drive',
    aiDigestCopyBtn: 'Copy Brief',
    toastPathCopied: 'Virtual path copied to clipboard',
    toastImported: (n) => `Imported ${n} local ${n === 1 ? 'file' : 'files'} into drive`,
    toastFolderCreated: (name) => `Created folder "${name}"`,
    toastRenamed: (name) => `Renamed to "${name}"`,
    toastMoved: (name) => `Moved "${name}"`,
    toastDeleted: (name) => `Deleted "${name}"`,
    toastPlanApplied: (m, t, doc) =>
      `Applied AI plan: ${m} moved, ${t} tagged${doc ? ', +1 summary .md saved' : ''}`,
    toastDigestSaved: (p) => `Saved digest to ${p}`,
    toastMountAdded: (name) => `Mounted "${name}"`,
    toastMountRemoved: (name) => `Unmounted "${name}"`,
    toastReadOnlyBlocked: 'Destination mount is read-only. Unlock it in Storage Mounts first.',
  },
  zh: {
    appSubtitle: '统一多存储虚拟文件浏览器',
    navExplorer: '文件浏览',
    navMounts: '存储挂载',
    sidebarMountedDrives: '已挂载存储',
    sidebarAllMounts: '全部挂载点',
    sidebarQuickFilters: '快捷筛选',
    sidebarStarred: '星标收藏',
    sidebarTags: '标签',
    sidebarClearTag: '清除',
    sidebarTotalStorage: '总存储配额',
    headerAiAssistant: 'AI 整理助手',
    headerThemeLight: '切换到浅色模式',
    headerThemeDark: '切换到深色模式',
    headerLangSwitchTitle: '切换中英文界面',
    searchPlaceholder: '搜索文件名、虚拟路径、标签或文本内容...',
    viewList: '列表视图',
    viewGrid: '缩略图视图',
    sortBy: '排序',
    sortName: '名称',
    sortSize: '大小',
    sortModified: '修改时间',
    actionNewFolder: '新建文件夹',
    actionNewNote: '新建笔记',
    actionImportFiles: '导入本地文件',
    actionCopyPath: '复制路径',
    actionUpDir: '上级目录',
    actionResetFilter: '重置筛选',
    filterStarredOnly: '仅看星标',
    labelReadOnlyMount: '当前挂载点为只读模式，可在「存储挂载」中关闭只读保护。',
    labelDisabledMount: '该存储挂载当前已在「存储挂载」中禁用。',
    labelCachingOn: '已开启缓存',
    labelReadOnly: '只读',
    labelWritable: '可读写',
    labelActive: '已启用',
    labelDisabled: '已停用',
    labelFilesCount: (n) => `${n} 个文件`,
    labelFoldersCount: (n) => `${n} 个文件夹`,
    colName: '名称',
    colMount: '所属挂载',
    colSize: '大小',
    colModified: '修改时间',
    colActions: '操作',
    emptyFolderTitle: '没有匹配的文件或文件夹',
    emptyFolderHint: '可将本地文件直接拖入此处、新建文件夹，或清除搜索条件。',
    dropOverlayTitle: '松开以导入本地文件到 OpenList',
    dropOverlayHint: '支持 Markdown、文本、JSON、CSV、代码、图片与音频，全程本地保存。',
    actionPreview: '预览',
    actionRename: '重命名',
    actionMove: '移动',
    actionDelete: '删除',
    actionDownload: '下载',
    actionStar: '加星标',
    actionUnstar: '取消星标',
    actionDigestAi: 'AI 摘要',
    modalNewFolderTitle: '新建文件夹',
    modalFolderNameLabel: '文件夹名称',
    modalFolderNamePlaceholder: '例如：invoices-2026',
    modalTargetMountLabel: '目标存储挂载',
    modalNewNoteTitle: '新建 Markdown 文档',
    modalNoteFileNameLabel: '文件名',
    modalNoteContentLabel: 'Markdown 内容',
    modalRenameTitle: '重命名项目',
    modalMoveTitle: '移动到文件夹',
    modalDestinationLabel: '选择目标目录',
    modalCancel: '取消',
    modalConfirm: '确认',
    modalCreate: '创建',
    modalSave: '保存',
    mountsTitle: '存储挂载管理',
    mountsSubtitle: '管理各虚拟挂载路径、存储驱动、容量配额、元数据缓存与只读保护策略。',
    mountsAddButton: '添加存储挂载',
    mountsAddModalTitle: '新增虚拟存储挂载',
    mountsEditModalTitle: '配置存储挂载',
    mountsNameLabel: '挂载名称',
    mountsPathLabel: '虚拟挂载路径',
    mountsDriverLabel: '存储驱动类型',
    mountsEndpointLabel: '源地址 / Bucket / 节点说明',
    mountsQuotaGbLabel: '配额容量 (GB)',
    mountsCacheToggle: '启用索引与元数据缓存',
    mountsReadOnlyToggle: '启用只读保护',
    mountsEnabledToggle: '启用此挂载点',
    mountsOpenDrive: '浏览目录',
    mountsEdit: '配置',
    mountsDelete: '卸载',
    mountsUsedOf: (used, total) => `${used} / ${total}`,
    previewRendered: '渲染视图',
    previewRaw: '源码视图',
    previewTable: '表格视图',
    previewFormatted: '格式化视图',
    previewTagsLabel: '标签',
    previewAddTagPlaceholder: '输入标签后回车',
    previewPlaySynth: '试听音频预览',
    previewStopSynth: '停止试听',
    previewAudioNoteHint: '内置本地 Web Audio 试听预览（适用于示例语音备忘录）。',
    aiDrawerTitle: 'AI 网盘整理与文档助手',
    aiTabOrganizer: '智能整理与搜索',
    aiTabDigest: '文件 / 目录摘要',
    aiNotice:
      '按需通过 Nimi Runtime 的 drive_assistant 模型槽位运行。应用前请预览建议的目录移动、标签与索引文件。',
    aiSampleBtn: '填入示例指令',
    aiPromptLabel: '使用自然语言搜索文件，或描述你希望如何整理网盘',
    aiPromptPlaceholder:
      '例如：把所有散落的项目笔记和账单整理到规范文件夹中，按主题打标签，并生成一份索引摘要...',
    aiRunBtn: '生成整理方案',
    aiStopBtn: '停止',
    aiApplyBtn: '一键应用方案并保存摘要文档',
    aiApplying: '正在应用...',
    aiAppliedDone: '方案已应用到网盘',
    aiMatchedFiles: '匹配到的文件',
    aiProposedMoves: '建议的目录移动',
    aiProposedTags: '规范标签更新',
    aiSummaryDocPreview: '生成的摘要索引文件 (.md)',
    aiDigestSelectFiles: '选择要生成摘要的 Markdown、文本、JSON 或 CSV 文件',
    aiDigestFocusLabel: '摘要关注重点（可选）',
    aiDigestFocusPlaceholder: '例如：提炼 Q2 里程碑、账单总额与核心风险项...',
    aiDigestRunBtn: '生成文档摘要',
    aiDigestSaveBtn: '保存摘要到网盘',
    aiDigestCopyBtn: '复制摘要',
    toastPathCopied: '已复制虚拟路径到剪贴板',
    toastImported: (n) => `已导入 ${n} 个本地文件到当前存储`,
    toastFolderCreated: (name) => `已创建文件夹「${name}」`,
    toastRenamed: (name) => `已重命名为「${name}」`,
    toastMoved: (name) => `已移动「${name}」`,
    toastDeleted: (name) => `已删除「${name}」`,
    toastPlanApplied: (m, t, doc) =>
      `已应用 AI 整理方案：移动 ${m} 项，更新 ${t} 项标签${doc ? '，并保存 1 份摘要文档' : ''}`,
    toastDigestSaved: (p) => `已保存摘要至 ${p}`,
    toastMountAdded: (name) => `已挂载「${name}」`,
    toastMountRemoved: (name) => `已卸载「${name}」`,
    toastReadOnlyBlocked: '目标挂载处于只读保护状态，请先在「存储挂载」中解除只读。',
  },
};

export function getMountDisplayName(
  mount: { readonly name: string; readonly nameZh: string },
  locale: AppLocale,
): string {
  return locale === 'zh' && mount.nameZh ? mount.nameZh : mount.name;
}

export function getMountDescription(
  mount: { readonly description: string; readonly descriptionZh: string },
  locale: AppLocale,
): string {
  return locale === 'zh' && mount.descriptionZh ? mount.descriptionZh : mount.description;
}
