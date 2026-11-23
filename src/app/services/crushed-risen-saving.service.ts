import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { apiUrl } from '../config/api.config';
import { formatSapApiFailureMessage } from '../utils/api-error.util';

export interface CrushedRisenSavingRecord {
  id: number;
  documentNumberFromProduction: string;
  itemCodeFromProduction: string;
  itemNameFromProduction: string;
  crsNumber: string;
  status: string;
}

export interface CrushedRisenSavingDetail extends CrushedRisenSavingRecord {
  productDocEntry: string;
  series: string;
  signedUser: string;
  remark: string;
  createDate: string;
  createTime: string;
  updateDate: string;
  updateTime: string;
  sapDocEntry: string;
  sapDocNum: string;
  lines: CrushedRisenSavingDetailLine[];
}

export interface CrushedRisenSavingDetailLine {
  machineId: string;
  machineName: string;
  moldNumber: string;
  cavityNumber: string;
  employeeShift: string;
  crushedRisenSaving: number | string | null;
}

export interface CrushedRisenSavingAddPayload {
  docNumPo: string;
  docEntryPo: string;
  itemCode: string;
  itemName: string;
  crsNumber: string;
  status: string;
  userSigned: string;
  remark: string;
  createDate: string;
  createTime: string;
  lines: CrushedRisenSavingAddLine[];
}

export interface CrushedRisenSavingAddLine {
  machineId: string;
  machineName: string;
  moldNumber: string;
  cavityNumber: string;
  employeeShift: string;
  crushedRisenSaving: number | null;
}

export interface CrushedRisenSavingUpdatePayload {
  remark: string;
  status: string;
  lines: CrushedRisenSavingUpdateLine[];
}

export interface CrushedRisenSavingUpdateLine {
  machineId: string;
  machineName: string;
  moldNumber: string;
  cavityNumber: string;
  employeeShift: string;
  crushedRisenSaving: number | string | null;
}

interface CrushedRisenSavingListResponse {
  status: boolean;
  message?: string;
  data: CrushedRisenSavingApiRecord[];
}

interface CrushedRisenSavingDetailResponse {
  status: boolean;
  message?: string;
  data: CrushedRisenSavingApiDetail;
}

interface CrushedRisenSavingApiRecord {
  id: number;
  doc_num_po: string;
  item_code: string;
  item_name: string;
  crs_number?: string | null;
  status: string;
}

interface CrushedRisenSavingApiDetail extends CrushedRisenSavingApiRecord {
  doc_entry_po: string;
  crs_number: string;
  series: string;
  user_signed: string;
  remark: string;
  create_date: string;
  create_time: string;
  update_date?: string | null;
  update_time?: string | null;
  updated_at?: string | null;
  sap_doc_entry?: string | null;
  sap_doc_num?: string | null;
  lines: CrushedRisenSavingDetailLine[];
}

const CRUSHED_RISEN_SAVING_LIST_URL = apiUrl('crushed-risen-saving-list');
const CRUSHED_RISEN_SAVING_DETAIL_URL = apiUrl('crushed-risen-saving-detail');
const CRUSHED_RISEN_SAVING_DELETE_URL = apiUrl('crushed-risen-saving-delete');
const CRUSHED_RISEN_SAVING_ADD_URL = apiUrl('crushed-risen-saving-add');
const CRUSHED_RISEN_SAVING_UPDATE_URL = apiUrl('crushed-risen-saving-update');

@Injectable({
  providedIn: 'root',
})
export class CrushedRisenSavingService {
  private readonly http = inject(HttpClient);

  addRecord(payload: CrushedRisenSavingAddPayload): Observable<unknown> {
    return this.http.post<unknown>(CRUSHED_RISEN_SAVING_ADD_URL, payload).pipe(
      map((response) => {
        if (response && typeof response === 'object' && !Array.isArray(response)) {
          const result = response as Record<string, unknown>;
          if (result['status'] === false || result['success'] === false) {
            throw new Error(
              formatSapApiFailureMessage(
                response,
                'Crushed Risen Saving record could not be saved.',
              ),
            );
          }
        }
        return response;
      }),
    );
  }

  updateRecord(id: number, payload: CrushedRisenSavingUpdatePayload): Observable<unknown> {
    const identifier = encodeURIComponent(String(id));
    return this.http
      .post<unknown>(`${CRUSHED_RISEN_SAVING_UPDATE_URL}/${identifier}`, payload)
      .pipe(
        map((response) => {
          if (response && typeof response === 'object' && !Array.isArray(response)) {
            const result = response as Record<string, unknown>;
            if (result['status'] === false || result['success'] === false) {
              throw new Error(
                formatSapApiFailureMessage(
                  response,
                  'Crushed Risen Saving record could not be updated.',
                ),
              );
            }
          }
          return response;
        }),
      );
  }

  fetchRecords(): Observable<CrushedRisenSavingRecord[]> {
    return this.http
      .get<CrushedRisenSavingListResponse>(CRUSHED_RISEN_SAVING_LIST_URL)
      .pipe(
        map((response) => {
          if (!response.status) {
            throw new Error(response.message || 'Failed to load Crushed Risen Saving records.');
          }

          return response.data.map((record) => ({
            id: record.id,
            documentNumberFromProduction: record.doc_num_po,
            itemCodeFromProduction: record.item_code,
            itemNameFromProduction: record.item_name,
            crsNumber: record.crs_number ?? '',
            status: record.status,
          }));
        }),
      );
  }

  fetchRecordDetail(id: number): Observable<CrushedRisenSavingDetail> {
    return this.http
      .get<CrushedRisenSavingDetailResponse>(
        `${CRUSHED_RISEN_SAVING_DETAIL_URL}/${encodeURIComponent(id)}`,
      )
      .pipe(
        map((response) => {
          if (!response.status) {
            throw new Error(response.message || 'Failed to load Crushed Risen Saving details.');
          }

          const record = response.data;
          const [updatedAtDate = '', rawUpdatedAtTime = ''] = (record.updated_at ?? '').split(/[T ]/);
          const updatedAtTime = rawUpdatedAtTime.replace(/\.\d+Z?$/, '').replace(/Z$/, '');
          return {
            id: record.id,
            documentNumberFromProduction: record.doc_num_po,
            itemCodeFromProduction: record.item_code,
            itemNameFromProduction: record.item_name,
            status: record.status,
            productDocEntry: record.doc_entry_po,
            crsNumber: record.crs_number,
            series: record.series,
            signedUser: record.user_signed,
            remark: record.remark,
            createDate: record.create_date,
            createTime: record.create_time,
            updateDate: updatedAtDate || record.update_date || '',
            updateTime: updatedAtTime || record.update_time || '',
            sapDocEntry: record.sap_doc_entry ?? '',
            sapDocNum: record.sap_doc_num ?? '',
            lines: record.lines,
          };
        }),
      );
  }

  deleteRecord(id: number): Observable<unknown> {
    return this.http
      .delete<unknown>(`${CRUSHED_RISEN_SAVING_DELETE_URL}/${encodeURIComponent(id)}`)
      .pipe(
        map((response) => {
          const result = response as Record<string, unknown> | null;
          if (
            result &&
            typeof result === 'object' &&
            !Array.isArray(result) &&
            (result['status'] === false || result['success'] === false)
          ) {
            throw new Error(
              formatSapApiFailureMessage(
                result,
                'Crushed Risen Saving record could not be deleted.',
              ),
            );
          }
          return response;
        }),
      );
  }
}
