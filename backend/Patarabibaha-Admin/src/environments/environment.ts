// This file can be replaced during build by using the `fileReplacements` array.
// `ng build` replaces `environment.ts` with `environment.prod.ts`.
// The list of file replacements can be found in `angular.json`.

export const environment = {
  production: false,
  fontendUrl: 'http://localhost:52502/',

  // baseApiURL: 'https://choicemarriage.com/backend-api/public/',
  // filePath:"https://choicemarriage.com/",
  // application_url: "https://admin.choicemarriage.com/"
  baseApiURL: 'http://localhost:3000/',
  // files through the Node API (as in production), so ID proofs / payment slips / horoscopes need a sign-in
  filePath: 'http://localhost:3000/',
  application_url: 'http://localhost:4200/'
};

/*
 * For easier debugging in development mode, you can import the following file
 * to ignore zone related error stack frames such as `zone.run`, `zoneDelegate.invokeTask`.
 *
 * This import should be commented out in production mode because it will have a negative impact
 * on performance if an error is thrown.
 */
// import 'zone.js/plugins/zone-error';  // Included with Angular CLI.
