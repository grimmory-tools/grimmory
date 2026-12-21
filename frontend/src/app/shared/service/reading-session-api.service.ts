import {inject, Service} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable} from 'rxjs';
import {API_CONFIG} from '../../core/config/api-config';
import {BookType} from '../../features/book/model/book.model';

export interface CreateReadingSessionDto {
  bookId: number;
  bookType: BookType;
  startTime: string;
  endTime: string;
  durationSeconds: number;
  durationFormatted: string;
  startProgress?: number;
  endProgress?: number;
  progressDelta?: number;
  startLocation?: string;
  endLocation?: string;
}

@Service()
export class ReadingSessionApiService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_CONFIG.BASE_URL}/api/v1/reading-sessions`;

  createSession(sessionData: CreateReadingSessionDto): Observable<void> {
    return this.http.post<void>(this.url, sessionData);
  }

  sendSessionBeacon(sessionData: CreateReadingSessionDto): boolean {
    try {
      const blob = new Blob([JSON.stringify(sessionData)], {type: 'application/json'});
      return navigator.sendBeacon(this.url, blob);
    } catch {
      return false;
    }
  }
}

