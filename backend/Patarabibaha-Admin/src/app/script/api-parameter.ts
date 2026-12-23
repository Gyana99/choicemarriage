import { HttpClient } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { Observable, of } from "rxjs";
import { switchMap } from "rxjs/operators";
import Swal from "sweetalert2";
import { ApiService } from "../services/api.service";
import { AppService } from "../services/app.service";
import { BlockUI, NgBlockUI } from "ng-block-ui";
import { CryptographyService } from "../services/cryptography.service";


@Injectable({
    providedIn: 'root'
})
export class ApiParameterScript {
    @BlockUI() blockUI: NgBlockUI;
    // **************************

    constructor(
        private http: HttpClient,
        private apiservices: ApiService,
        private appservices: AppService,
        private cryptography: CryptographyService

    ) {
        
    }


    /** Same shape as an API "not successful" answer, so every screen's existing else branch can show it. */
    private failure(err: any) {
        const message = err?.status === 0
            ? 'Cannot reach the server. Please check your connection and try again.'
            : (typeof err?.error?.message === 'string' && err.error.message) || 'Something went wrong. Please try again.'
        return { success: false, status: false, data: [], message }
    }

    /** Passes the answer on; a failed request becomes a normal { success: false, message } answer. */
    private relay(observer: any) {
        return {
            next: (res: any) => {
                observer.next(res);
                observer.complete();
            },
            error: (err: any) => {
                observer.next(this.failure(err));
                observer.complete();
            }
        }
    }

    /** Like savedata, but refuses a blank name or one that already exists (all `keys` columns equal). */
    public saveUnique(db: string, apiData: any, keys: string[]): Observable<any> {
        return this.whenUnique(db, apiData, keys, () => this.savedata(db, apiData))
    }

    /** Like updatedata, but refuses a blank name or one that another record already uses. */
    public updateUnique(db: string, apiData: any, keys: string[]): Observable<any> {
        return this.whenUnique(db, apiData, keys, () => this.updatedata(db, apiData))
    }

    private whenUnique(db: string, apiData: any, keys: string[], write: () => Observable<any>): Observable<any> {
        const whereConditions: any = {}
        for (const key of keys) {
            const value = typeof apiData.data[key] === 'string' ? apiData.data[key].trim() : apiData.data[key]
            if (value === '' || value === null || value === undefined) {
                return of({ success: false, status: false, data: [], message: 'Please fill in all fields.' })
            }
            apiData.data[key] = value
            whereConditions[key] = value
        }
        // a record hidden by the bulk delete of these screens does not block its name
        if (['country', 'state', 'city'].includes(db)) whereConditions.deleted = 0
        const ownId = apiData.whereConditions?.id
        return this.fetchdata(db, { projection: ['*'], whereConditions }).pipe(
            switchMap((res: any) => {
                const taken = res.success && res.data.some((row: any) => ownId === undefined || row.id != ownId)
                return taken
                    ? of({ success: false, status: false, data: [], message: `"${apiData.data[keys[0]]}" already exists.` })
                    : write()
            })
        )
    }

    /**
      * {
             "table":"country_table",
             "projection":["*"],
             "whereConditions":[
                 ["country_name", "INDIA"]
 
           ],
           "whereNotConditions":{}
         }
 
      * @param db
      * @param apiData
      * @param offset :Numbser
      * @param limit :Numbser
      * @param order_by
      * @example "column_name"
      * @author Suryanarayan Biswal
      * @since 20-10-2022
      */
    public fetchdata(db: string, apiData: any, offset: Number = 0, limit: Number = 20000, order_by?: string) {
        const simpleObservable = new Observable((observer) => {
            try {
                apiData['table'] = db;
                apiData['offset'] = offset
                apiData['limit'] = limit
                apiData['order_by'] = order_by && order_by !== '' ? order_by : ''
                apiData['whereNotConditions'] = apiData['whereNotConditions'] ? apiData['whereNotConditions'] : {}
                this.blockUI.start("Please Wait")
                const encryptedData = this.cryptography.encryptData(apiData)
                this.apiservices.getdata(encryptedData).subscribe(
                    (res: any) => {


                        this.blockUI.stop()
                        res = JSON.parse(this.cryptography.decryptData(JSON.stringify(res)));
                        observer.next(res);
                        observer.complete();
                    }, (err: any) => {
                        this.blockUI.stop()
                        observer.next(this.failure(err));
                        observer.complete();
                    }
                )
            } catch (error) {
                this.blockUI.stop()
                
                observer.next(this.failure(error));
                observer.complete();
            }
        });
        return simpleObservable;
    }


    /**
     * {
             "table":"country_table",
            "data":{},
             "whereConditions":{
                 "country_name":"INDIA"
             ]
         } Upadte data parametr formate


     * @param db
     * @param apiData
     * @returns
     * @author Suryanarayan Biswal
     * @since 20-10-2022
     */
    public updatedata(db: string, apiData: any) {
        const simpleObservable = new Observable((observer) => {
            try {
                apiData['table'] = db;
                const encryptedData = this.cryptography.encryptData(apiData)
                this.apiservices.update(encryptedData).subscribe(this.relay(observer))
            } catch (error) {
                
                observer.next(this.failure(error));
                observer.complete();
            }
        });
        return simpleObservable;
    }


    /**
    * {
        "data":"case_status='accepted'",
        "db":"agriculture_case",
        "loginInfo":{
                        "email":"cchiku1999@gmail.com",
                            "id": "SURYA1234",
                            "isLogin": true,
                            "name": "SURYANARAYAN BISWAL",
                            "role": "agri"
                    }

        }

    * @param db
    * @param apiData
    * @returns
    * @author Suryanarayan Biswal
    * @since 20-10-2022
    */
    public savedata(db: string, apiData: any) {
        const simpleObservable = new Observable((observer) => {
            try {
                apiData['table'] = db;
                apiData['isJsonData'] = apiData['isJsonData'] ? apiData['isJsonData'] : false;
                apiData['jsonDataID'] = apiData['isJsonData'] ? apiData['jsonDataID'] : {}
                
                // const appConfig = this.appservices.getappconfig;
                // const loginInfo = this.appservices.authStatus;
                // let getrole = loginInfo['role'] ? loginInfo['role'] : '';
                // let outh = appConfig['roleConfig'][getrole] ? appConfig['roleConfig'][getrole]['authorizationDBAcess'].includes(db) : false;
                // let outhForUpdate = appConfig['roleConfig'][getrole] ? appConfig['roleConfig'][getrole]['authorizationDBAcessForUpdate'] ? appConfig['roleConfig'][getrole]['authorizationDBAcessForUpdate'].includes(db) : false : false;
                // if (appConfig['roleConfig'][getrole] && (outh && outhForUpdate)) {
                //     apiData['loginInfo'] = loginInfo;

                

                const encryptedData = this.cryptography.encryptData(apiData)
                this.apiservices.save(encryptedData).subscribe(this.relay(observer))
                // } else {
                //     observer.next({ "success": false, "message": "Permission Denied To Save Date" });
                //     observer.complete();
                // }
            } catch (error) {
                
                observer.next(this.failure(error));
                observer.complete();
            }
        });
        return simpleObservable;
    }

    /**
    * @param db
    * @example "DB_NAME"
    * @param apiData
    * @example  {"whereConditions": { user_ID: this.appservices.authStatus.profile_id }}
    * @author Suryanarayan Biswal
    * @since 20-10-2022
    */
    public deletedata(db: string, apiData: any) {
        const simpleObservable = new Observable((observer) => {
            try {
                apiData['table'] = db;
                if (apiData['multidelete'] == undefined) {
                    apiData['multidelete'] = false
                    apiData['data'] = ''
                }
                // const appConfig = this.appservices.getappconfig;
                // const loginInfo = this.appservices.authStatus;
                // let getrole = loginInfo['role'] ? loginInfo['role'] : '';
                // let outh = appConfig['roleConfig'][getrole] ? appConfig['roleConfig'][getrole]['authorizationDBAcess'].includes(db) : false;
                // let outhForDelete = appConfig['roleConfig'][getrole] ? appConfig['roleConfig'][getrole]['authorizationDBAcessForDelete'] ? appConfig['roleConfig'][getrole]['authorizationDBAcessForDelete'].includes(db) : false : false;
                // if (appConfig['roleConfig'][getrole] && (outh && outhForDelete)) {
                //     apiData['loginInfo'] = loginInfo;
                const encryptedData = this.cryptography.encryptData(apiData)
                this.apiservices.delete(encryptedData).subscribe(this.relay(observer))
                // } else {
                //     observer.next({ "success": false, "message": "Permission Denied for Delete Operation" });
                //     observer.complete();
                // }
            } catch (error) {
                
                observer.next(this.failure(error));
                observer.complete();
            }
        });
        return simpleObservable;
    }





    /**
   * {
       "data":"case_status='accepted'",
       "db":"agriculture_case",
       "projection":"case_id='WAC4641665460808ggggddd'",
       "loginInfo":{
                       "email":"cchiku1999@gmail.com",
                           "id": "SURYA1234",
                           "isLogin": true,
                           "name": "SURYANARAYAN BISWAL",
                           "role": "agri"
                   }

       }
  * @param requestId ,100(For Adding New product) ,101(For Updating Product)
   * @param db
   * @param apiData
   * @returns
   * @author Suryanarayan Biswal
   * @since 01-11-2022
   */
    public fetchDataFormQuery(query: any) {
        const simpleObservable = new Observable((observer) => {
            try {
                var apData = {
                    "query": query
                }
                query = this.cryptography.encryptData(apData)
                this.apiservices.fetchDataQueryApi(query).subscribe(
                    (res: any) => {
                        try {
                            res = JSON.parse(this.cryptography.decryptData(JSON.stringify(res)));
                            observer.next(res);
                            observer.complete();
                        } catch (error) {
                            observer.next({ success: false, message: error });
                            observer.complete();

                        }

                    }, (err: any) => {
                        observer.next(this.failure(err));
                        observer.complete();
                    }
                )

            } catch (error) {
                
                observer.next(this.failure(error));
                observer.complete();
            }
        });
        return simpleObservable;
    }

    /**
       * @param FilePath
       * @param FileName
       * @returns
       * @author Suryanarayan Biswal
       * @since 01-11-2022
       */
    public deleteImageFile(FilePath: any, FileName: any) {
        const simpleObservable = new Observable((observer) => {
            try {
                // apiData['db'] = db;
                var apiData: any = {}
                apiData['FilePath'] = FilePath;
                apiData['FileName'] = FileName;
                // const appConfig = this.appservices.getappconfig;
                const loginInfo = this.appservices.authStatus;
                let getrole = loginInfo['role'] ? loginInfo['role'] : false;
                // let outh = appConfig['roleConfig'][getrole] ? appConfig['roleConfig'][getrole]['authorizationDBAcess'].includes(db) : false;
                // let outhForUpdate = appConfig['roleConfig'][getrole] ? appConfig['roleConfig'][getrole]['authorizationDBAcessForUpdate'] ? appConfig['roleConfig'][getrole]['authorizationDBAcessForUpdate'].includes(db) : false : false;
                if (getrole) {
                    apiData['loginInfo'] = loginInfo;
                    this.apiservices.deleteImage(apiData).subscribe(this.relay(observer))
                } else {
                    observer.next({ "success": false, "message": "Permission Denied To Update Database" });
                    observer.complete();
                }
            } catch (error) {
                
                observer.next(this.failure(error));
                observer.complete();
            }
        });
        return simpleObservable;
    }





    /**
        * {

            "user_id":''

            }

        * @param apiData
        * @returns
        * @author Suryanarayan Biswal
        * @since 11-06-2023
        */
    public getprofile(apidata: any) {
        const simpleObservable = new Observable((observer) => {
            try {

                this.apiservices.getprofile(apidata).subscribe(this.relay(observer))

            } catch (error) {
                
                observer.next(this.failure(error));
                observer.complete();
            }
        });
        return simpleObservable;
    }

    /* @param apiData
    * @returns
    * @author Suryanarayan Biswal
    * @since 11-06-2023
    */
    public makeActinForMultipulData(db: any, apidata: any) {

        const simpleObservable = new Observable((observer) => {
            try {
                apidata['table'] = db;
                this.apiservices.makeActinForMultipulData(apidata).subscribe(this.relay(observer))

            } catch (error) {
                
                observer.next(this.failure(error));
                observer.complete();
            }
        });
        return simpleObservable;
    }
    public makeActinForMultipuldeleteData(db: any, apidata: any) {

        const simpleObservable = new Observable((observer) => {
            try {
                apidata['table'] = db;
                this.apiservices.makeActinForMultipuldeleteData(apidata).subscribe(this.relay(observer))

            } catch (error) {
                
                observer.next(this.failure(error));
                observer.complete();
            }
        });
        return simpleObservable;
    }

}
