export type NoteType = 'note' | 'spreadsheet' | 'pdf';

export interface UINoteFolder {
  id: string;
  name: string;
  color: string;
  icon?: string;
  parentId?: string | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface UINote {
  id: string;
  title: string;
  content: string;
  noteType?: NoteType;
  fileKey?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
  folderId: string | null;
  isPinned: boolean;
  color?: string | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}
