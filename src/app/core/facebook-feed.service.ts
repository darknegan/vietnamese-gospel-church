import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, Observable, of } from 'rxjs';

export interface FacebookPost {
  readonly id: string;
  readonly message?: string;
  readonly createdTime: string;
  readonly permalinkUrl?: string;
  readonly imageUrl?: string;
}

export interface FacebookPhoto {
  readonly id: string;
  readonly name?: string;
  readonly createdTime: string;
  readonly link?: string;
  readonly imageUrl: string;
}

export interface FacebookListResponse<T> {
  readonly configured: boolean;
  readonly items: readonly T[];
  readonly fetchedAt?: string;
}

const EMPTY_POSTS: FacebookListResponse<FacebookPost> = { configured: false, items: [] };
const EMPTY_PHOTOS: FacebookListResponse<FacebookPhoto> = { configured: false, items: [] };

@Injectable({ providedIn: 'root' })
export class FacebookFeedService {
  private readonly http = inject(HttpClient);

  getPosts(): Observable<FacebookListResponse<FacebookPost>> {
    return this.http.get<FacebookListResponse<FacebookPost>>('/api/facebook/posts').pipe(
      catchError(() => of(EMPTY_POSTS)),
    );
  }

  getPhotos(): Observable<FacebookListResponse<FacebookPhoto>> {
    return this.http.get<FacebookListResponse<FacebookPhoto>>('/api/facebook/photos').pipe(
      catchError(() => of(EMPTY_PHOTOS)),
    );
  }
}