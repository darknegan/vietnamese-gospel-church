export interface NormalizedPost {
  id: string;
  message?: string;
  createdTime: string;
  permalinkUrl?: string;
  imageUrl?: string;
}

export interface NormalizedPhoto {
  id: string;
  name?: string;
  createdTime: string;
  link?: string;
  imageUrl: string;
}

export interface FacebookListResponse<T> {
  configured: boolean;
  items: T[];
  fetchedAt?: string;
}

export interface SnapshotPayload<T> {
  items: T[];
  fetchedAt: string;
}
