/**
 * Single ES-module entry point for the `secure-web-storage` package (CommonJS, no type definitions).
 * Files used to call `require('secure-web-storage')` themselves, which made webpack treat them as
 * CommonJS modules ("CommonJS or AMD dependencies can cause optimization bailouts").
 * The package itself is listed in angular.json → allowedCommonJsDependencies.
 */
// @ts-ignore — the package ships no typings; its module.exports is the SecureStorage constructor
import SecureStorageLib from 'secure-web-storage';

export const SecureStorage: any = SecureStorageLib;
