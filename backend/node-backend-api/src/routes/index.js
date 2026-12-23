'use strict';

/**
 * Route table — a 1:1 copy of backed-api/routes/web.php.
 *
 * Lumen quirk preserved: when a path is registered twice, the LAST registration wins. That made
 * /addUserDataFirstApi, /addUserDataSecondApi and /getAllData public even though they also
 * appear inside the JWT group. Those are therefore registered as public here.
 *
 * A path that exists with another HTTP method answers 405, like Lumen.
 */
const express = require('express');
const { jwtAuth, optionalAuth, requireAdmin } = require('../middleware/jwtAuth');
const { loginLimiter, resetRequestLimiter, resetTokenLimiter, brandingHeavyLimiter, brandingMailLimiter } = require('../middleware/rateLimiters');
const { singleFile } = require('../middleware/upload');
const { send } = require('../utils/response');

const auth = require('../controllers/authController');
const crud = require('../controllers/crudController');
const user = require('../controllers/userController');
const lookup = require('../controllers/lookupController');
const member = require('../controllers/memberController');
const plan = require('../controllers/planController');
const upload = require('../controllers/uploadController');
const memberRequests = require('../controllers/memberRequestsController');
const app = require('../controllers/appController');
const account = require('../controllers/accountController');
const mail = require('../controllers/mailController');
const story = require('../controllers/successStoryController');
const pdf = require('../controllers/pdfController');
const matchCtl = require('../controllers/matchController');
const adv = require('../controllers/advertisementController');
const memberAccess = require('../controllers/memberAccessController');
const membership = require('../controllers/membershipController');
const dashboard = require('../controllers/dashboardController');
const { adminAudit, AUDITED } = require('../middleware/adminAudit');
const brandingCtl = require('../controllers/brandingController');
const memberProfile = require('../controllers/memberProfileController');
const memberReview = require('../controllers/memberReviewController');
const deleteRequests = require('../controllers/deleteRequestController');
const storyAdmin = require('../controllers/storyAdminController');
const approvals = require('../controllers/approvalsController');
const planAdmin = require('../controllers/planAdminController');
const planAssign = require('../controllers/planAssignController');
const centralSync = require('../controllers/centralSyncController');
const integrationAdmin = require('../controllers/integrationAdminController');
const { buildIntegrationRouter } = require('./integration');

/**
 * Website branding (Admin → Settings → Website Branding). Admin routes: JWT + admin + SUPER_ADMIN,
 * and every change is written to admin_activity_log.
 */
const BRANDING_ADMIN = [
  ['get', '/api/admin/branding', brandingCtl.getAdmin],
  ['put', '/api/admin/branding', brandingCtl.update],
  ['post', '/api/admin/branding/upload', brandingHeavyLimiter, brandingCtl.uploadMiddleware, brandingCtl.upload],
  ['post', '/api/admin/branding/preview-watermark', brandingHeavyLimiter, brandingCtl.previewWatermark],
  ['post', '/api/admin/branding/preview-pdf', brandingHeavyLimiter, brandingCtl.previewPdf],
  ['post', '/api/admin/branding/test-email', brandingMailLimiter, brandingCtl.testEmail],
  ['post', '/api/admin/branding/reset', brandingCtl.reset],
  ['post', '/api/admin/branding/regenerate-watermarks', brandingHeavyLimiter, brandingCtl.regenerateWatermarks],
  ['get', '/api/admin/branding/regenerate-watermarks', brandingCtl.watermarkStatus],
  ['get', '/api/admin/branding/history', brandingCtl.history],
];
const BRANDING_AUDITED = new Set(['/api/admin/branding', '/api/admin/branding/upload', '/api/admin/branding/reset', '/api/admin/branding/regenerate-watermarks']);

/** [method, path, ...handlers]; `protect` = inside the Lumen JWT group. */
const PROTECTED = [
  ['post', '/fetch', crud.fetch],
  ['post', '/save', crud.save],
  ['delete', '/delete', crud.remove],
  ['post', '/update', crud.update],
  ['post', '/getDataFormQuery', crud.dynaQuay],
  // admin landing dashboard: every card, chart and recent list in one call
  ['post', '/dashboardStats', dashboard.dashboardStats],
  ['post', '/socialMediaLink', lookup.socialMediaLink],
  ['post', '/getsocialMediaLink', lookup.getsocialMediaLink],
  ['post', '/country', lookup.country],
  ['post', '/state', lookup.state],
  ['post', '/makeActinForMultipulData', crud.makeActinForMultipulData],
  ['post', '/makeActinForMultipuldeleteData', crud.makeActinForMultipuldeleteData],
  ['post', '/insertData', crud.insertData],
  ['post', '/getprofile', user.fatchAllaDataByUserId],
  ['post', '/zodiacs', lookup.zodiacs],
  ['post', '/nakshatra', lookup.nakshatra],
  ['post', '/upload', singleFile('file'), user.uploadImage],
  ['post', '/uplodeimageadmin', user.uplodeimageadmin],
  ['post', '/annual_income', lookup.annualIncome],
  ['post', '/city', lookup.city],
  ['post', '/privacypolicy', lookup.privacypolicy],
  ['post', '/contactus', lookup.contactus],
  ['post', '/termandcondition', lookup.termandcondition],
  ['post', '/userActivation', user.userActivation],
  ['post', '/profileValidation', user.profileValidation],
  ['post', '/matches', matchCtl.matches],
  ['post', '/matchPersent', matchCtl.matchPersent],
  ['post', '/getplandata', matchCtl.getplandata],
  ['post', '/getUserPlan', member.getMembersheepPlan],
  ['get', '/getUserPlan', member.getMembersheepPlan],
  ['post', '/callCalculation', plan.callCalculation],
  ['post', '/sendMessageCalculation', plan.sendMessageCalculation],
  ['post', '/horscopeCalculation', plan.horscopeCalculation],
  ['post', '/contactViewOtherCalculation', plan.contactViewOtherCalculation],
  ['post', '/contactViewCalculation', plan.contactViewCalculation],
  ['post', '/logoUplode', upload.logoUplode],
  ['post', '/homeLogoUplode', upload.homeLogoUplode],
  ['post', '/bannerAdv', adv.create],
  ['post', '/bannerAdvUpdate', adv.update],
  ['post', '/bannerAdvDelete', adv.remove],
  ['post', '/bannerUplode', upload.bannerUplode],
  ['post', '/cast_matches', matchCtl.matchByCast],
  ['post', '/coloumUpdated', account.coloumUpdated],
  ['post', '/premium_matches', matchCtl.premimusMatches],
  ['post', '/getLoginCount', app.getLoginCount],
  ['post', '/getLikeCount', app.getLikeCount],
  ['post', '/secondPass', account.secondPass],
  ['post', '/firstPass', account.firstPass],
  ['post', '/passwordresetbyadmin', account.passwordresetbyadmin],
  ['post', '/updateEditedPlanDetails', member.updateEditedPlanDetails],
  ['post', '/getUserBlockList', app.getUserBlockList],
  ['post', '/waterMark', upload.waterMark],
  ['post', '/barCode', upload.barCode],
  ['post', '/profileView', plan.profileView],
  ['post', '/sendEmail', mail.sendEmail],
  ['post', '/getAllDataById', user.getAllDataById],
  // admin member profile page (/user/:id): every section, photos, documents and plan usage in one call
  ['post', '/admin/memberProfile', memberProfile.memberProfile],
  // admin review actions (one transaction each, refused when already done) and member activity
  ['post', '/admin/reviewPhoto', memberReview.reviewPhoto],
  ['post', '/admin/reviewDocument', memberReview.reviewDocument],
  ['post', '/admin/reviewChangeRequest', memberReview.reviewChangeRequest],
  ['post', '/admin/memberActivity', memberReview.memberActivity],
  ['post', '/admin/updateMemberContact', memberReview.updateMemberContact],
  // Approve → Delete Request page: list with summary, details, approve (removes the profile as before), reject
  ['post', '/admin/deleteRequests', deleteRequests.list],
  ['post', '/admin/deleteRequests/summary', deleteRequests.summary],
  ['post', '/admin/deleteRequests/detail', deleteRequests.detail],
  ['post', '/admin/deleteRequests/approve', deleteRequests.approve],
  ['post', '/admin/deleteRequests/reject', deleteRequests.reject],
  // Membership plans (/viweplan-page, /addplan-page) and plan types (/type-page)
  ['post', '/admin/plans', planAdmin.listPlans],
  ['post', '/admin/plans/detail', planAdmin.planDetail],
  ['post', '/admin/plans/save', planAdmin.savePlan],
  ['post', '/admin/plans/status', planAdmin.planStatus],
  ['post', '/admin/plans/delete', planAdmin.deletePlan],
  ['post', '/admin/planTypes', planAdmin.listTypes],
  ['post', '/admin/planTypes/save', planAdmin.saveType],
  ['post', '/admin/planTypes/status', planAdmin.typeStatus],
  ['post', '/admin/planTypes/delete', planAdmin.deleteType],
  // Add to Paid (/addtopaid) and Upgrade (/upgrade)
  ['post', '/admin/membership/search', planAssign.search],
  ['post', '/admin/membership/member', planAssign.member],
  ['post', '/admin/membership/plans', planAssign.plans],
  ['post', '/admin/membership/preview', planAssign.preview],
  ['post', '/admin/membership/activate', planAssign.activate],
  // Approve pages (users, photos, ID proof, horoscope, SAL, gender / email / mobile / WhatsApp changes) and home approval cards
  ['post', '/admin/approvals', approvals.list],
  ['post', '/admin/approvals/summary', approvals.summary],
  ['post', '/admin/approvals/detail', approvals.detail],
  ['post', '/admin/approvals/reject', approvals.reject],
  ['post', '/admin/approvals/members', approvals.members],
  ['post', '/admin/centralSync/summary', centralSync.summary],
  ['post', '/admin/centralSync/events', centralSync.events],
  ['post', '/admin/centralSync/status', centralSync.status],
  ['post', '/admin/centralSync/retry', centralSync.retry],
  // Child Websites: integration credentials, synchronized members and sync history (integration API)
  ['post', '/admin/integration/sites', integrationAdmin.sites],
  ['post', '/admin/integration/sites/save', integrationAdmin.saveSite],
  ['post', '/admin/integration/sites/key', integrationAdmin.newKey],
  ['post', '/admin/integration/sites/status', integrationAdmin.siteStatus],
  ['post', '/admin/integration/members', integrationAdmin.members],
  ['post', '/admin/integration/lookup', integrationAdmin.lookup],
  ['post', '/admin/integration/history', integrationAdmin.history],
  // Approve → Success Story page: list with summary, details, approve / reject / publish / unpublish, add / edit, delete
  ['post', '/admin/successStories', storyAdmin.list],
  ['post', '/admin/successStories/detail', storyAdmin.detail],
  ['post', '/admin/successStories/review', storyAdmin.reviewStory],
  ['post', '/admin/successStories/save', storyAdmin.save],
  ['post', '/admin/successStories/delete', storyAdmin.remove],
  ['post', '/filterData', matchCtl.filterData],
  ['post', '/sendData', mail.sendData],
  ['post', '/getAllCount', app.getAllCount],
  ['post', '/checkpass', loginLimiter, account.checkpass],
  ['post', '/idProofUplode', upload.idProofUplode],
  // member's own approval requests: status of each, and change requests (validated, one open per kind)
  ['post', '/member/requests', memberRequests.requests],
  ['post', '/member/changeRequest', memberRequests.changeRequest],
  ['post', '/horoscopeUplode', upload.horoscopeUplode],
  ['post', '/paymentSlipUplode', upload.paymentSlipUplode],
  ['post', '/recommend_matches', matchCtl.matchesforindivisual],
  ['post', '/RecentlyJoinedMatches', matchCtl.RecentlyJoinedMatches],
  ['post', '/getOnlinedata', matchCtl.getOnlinedata],
  ['post', '/Perfect_Match', matchCtl.perfactMatch],
  ['post', '/spotlight', matchCtl.getSpotlightdata],
  ['post', '/byCastpremimusMatches', matchCtl.byCastpremimusMatches],
  ['post', '/byCastgetOnlinedata', matchCtl.byCastgetOnlinedata],
  ['post', '/byCastgetSpotlightdata', matchCtl.byCastgetSpotlightdata],
  ['post', '/byCastRecentlyJoinedMatches', matchCtl.byCastRecentlyJoinedMatches],
  ['post', '/byCastFreeMatches', matchCtl.byCastFreeMatches],
  ['post', '/byOtherCastFreeMatches', matchCtl.byOtherCastFreeMatches],
  ['post', '/byOtherCastpremimusMatches', matchCtl.byOtherCastpremimusMatches],
  ['post', '/byOtherCastgetOnlinedata', matchCtl.byOtherCastgetOnlinedata],
  ['post', '/byOtherCastgetSpotlightdata', matchCtl.byOtherCastgetSpotlightdata],
  ['post', '/byOtherCastRecentlyJoinedMatches', matchCtl.byOtherCastRecentlyJoinedMatches],
  ['post', '/byOtherCastmatchesforindivisual', matchCtl.byOtherCastmatchesforindivisual],
  ['post', '/deleteRequest', account.deleteRequest],
  // Member profile: View Contact / Request for Kundali (all plan checks and deductions on the server)
  ['post', '/memberProfileAccess', memberAccess.memberProfileAccess],
  ['post', '/viewMemberContact', memberAccess.viewMemberContact],
  ['post', '/requestKundali', memberAccess.requestKundali],
  // Membership packages: My Plan data, read-only check, and the package-limited activities
  // (check + deduct once + activity row in one transaction, see services/membershipService.js)
  ['post', '/membership/status', membership.status],
  ['post', '/membership/check', membership.check],
  ['post', '/membership/profileView', membership.profileView],
  ['post', '/membership/horoscopeView', membership.horoscopeView],
  ['post', '/membership/startChat', membership.startChat],
  ['post', '/membership/sendMessage', membership.sendMessage],
];

/** Public routes. optionalAuth lets a few legacy-public endpoints recognise admin tokens. */
const PUBLIC = [
  ['post', '/getsetdata', user.getsetdata],
  ['post', '/save10', jwtAuth, crud.save], // see docs/API_MAPPING.md: unauthenticated generic write closed
  ['post', '/update10', jwtAuth, crud.update],
  ['get', '/setting', app.settings],
  ['post', '/adminLogin', loginLimiter, auth.adminLogin],
  ['post', '/auth', loginLimiter, auth.userLogin],
  ['post', '/generate_reset_password', resetRequestLimiter, auth.generateResetLink],
  ['get', '/reset_password_token_validator', resetTokenLimiter, auth.validateToken],
  ['post', '/reset_password', resetTokenLimiter, auth.resetPassword], // authorised by the one-time reset token, not a login JWT
  ['post', '/addUserDataFirstApi', user.addUserDataFirstApi],
  ['post', '/addUserDataFirstApi10', user.addUserDataFirstApi10],
  ['post', '/addUserDataSecondApi', user.addUserDataSecondApi],
  ['post', '/getAllData', member.getAllData],
  ['post', '/aboutus', optionalAuth, lookup.aboutus],
  ['post', '/unsecuredFatchquary', crud.unsecuredFatchquary],
  ['post', '/feedback', app.feedback],
  ['post', '/byCastmatchesforindivisual', optionalAuth, matchCtl.byCastmatchesforindivisual],
  ['post', '/memberpaln', optionalAuth, member.memberpaln],
  ['post', '/successStory', optionalAuth, story.successStory],
  ['post', '/dataBaseBackup', optionalAuth, app.dataBaseBackup],
  ['post', '/sendMailForChange', optionalAuth, mail.sendMailForChange],
  ['post', '/sendCustmMail', optionalAuth, mail.sendCustmMail],
  ['post', '/generate-pdf', pdf.generatePDF],
  ['post', '/generatemergepdf', pdf.generateMergePDF],
  ['post', '/expiredMail', optionalAuth, mail.expiredMail],
  ['post', '/freeMail', optionalAuth, mail.freeMail],
  ['post', '/eventImageUplode', optionalAuth, upload.eventImageUplode],
  ['post', '/feedbackAdminEntry', optionalAuth, app.feedbackAdminEntry],
  ['get', '/sendExpireMesagewhenpakageexpire', plan.sendExpireMesagewhenpakageexpire],
  ['get', '/SendMatchaes', plan.SendMatchaes],
  ['post', '/suspended', auth.suspended],
  ['post', '/getcitynamefromlogitudeandlatitude', upload.getCityNameFromLongitudeAndLatitude],
  ['post', '/dynaquayunsequary', crud.dynaQuayUnsequary],
  ['post', '/contactViewOveralCalculation', plan.contactViewOveralCalculation],
  ['post', '/countryState', app.countryState],
  // active advertisement banners for the public site (safe columns only)
  ['get', '/advertisements', adv.publicList],
  ['post', '/advertisements', adv.publicList],
  // central platform only (CENTRAL_RECEIVER_ENABLED); server-to-server, own site-key authorisation
  ['post', '/central/sync/events', centralSync.receive],
];

const PUBLIC_OVERRIDES = new Set(['/addUserDataFirstApi', '/addUserDataSecondApi', '/getAllData']);

/**
 * Called by the admin panel only (checked against both Angular apps). Lumen accepted any member
 * token here, so a member could activate or upgrade a membership or change the site logo.
 */
const ADMIN_ONLY = new Set([
  '/userActivation', '/profileValidation', '/updateEditedPlanDetails', '/logoUplode', '/homeLogoUplode', '/bannerUplode', '/bannerAdv', '/bannerAdvUpdate', '/bannerAdvDelete',
  '/waterMark', '/barCode', '/uplodeimageadmin', '/sendData', '/socialMediaLink', '/getLoginCount', '/getLikeCount',
  '/makeActinForMultipulData', '/makeActinForMultipuldeleteData',
  '/dashboardStats', '/admin/memberProfile',
  '/admin/reviewPhoto', '/admin/reviewDocument', '/admin/reviewChangeRequest', '/admin/memberActivity', '/admin/updateMemberContact',
  '/admin/deleteRequests', '/admin/deleteRequests/summary', '/admin/deleteRequests/detail', '/admin/deleteRequests/approve', '/admin/deleteRequests/reject',
  '/admin/plans', '/admin/plans/detail', '/admin/plans/save', '/admin/plans/status', '/admin/plans/delete',
  '/admin/planTypes', '/admin/planTypes/save', '/admin/planTypes/status', '/admin/planTypes/delete',
  '/admin/membership/search', '/admin/membership/member', '/admin/membership/plans', '/admin/membership/preview', '/admin/membership/activate',
  '/admin/approvals', '/admin/approvals/summary', '/admin/approvals/detail', '/admin/approvals/reject', '/admin/approvals/members',
  '/admin/centralSync/summary', '/admin/centralSync/events', '/admin/centralSync/status', '/admin/centralSync/retry',
  '/admin/integration/sites', '/admin/integration/sites/save', '/admin/integration/sites/key', '/admin/integration/sites/status',
  '/admin/integration/members', '/admin/integration/lookup', '/admin/integration/history',
  '/admin/successStories', '/admin/successStories/detail', '/admin/successStories/review', '/admin/successStories/save', '/admin/successStories/delete',
  // Took any member's contact counters by id; the member page now uses /viewMemberContact.
  '/contactViewCalculation', '/contactViewOtherCalculation',
  // Took any member's counters by id, without checking the plan; members now use /membership/*.
  '/callCalculation', '/sendMessageCalculation', '/horscopeCalculation', '/profileView',
]);

function buildRouter() {
  const router = express.Router({ caseSensitive: true });
  const methodsByPath = new Map();
  const register = (method, path, handlers) => {
    router[method](path, ...handlers);
    if (!methodsByPath.has(path)) methodsByPath.set(path, new Set());
    methodsByPath.get(path).add(method.toUpperCase());
  };

  router.get('/', (req, res) => res.type('text/plain').send('Lumen (10.0.4) (Laravel Components ^10.0)'));

  // admin changes are written to admin_activity_log once they succeed (middleware/adminAudit.js)
  const audit = (path) => (AUDITED.has(path) ? [adminAudit(path)] : []);
  for (const [method, path, ...handlers] of PUBLIC) {
    register(method, path, AUDITED.has(path) ? [optionalAuth, ...audit(path), ...handlers] : handlers);
  }
  for (const [method, path, ...handlers] of PROTECTED) {
    if (!PUBLIC_OVERRIDES.has(path)) {
      register(method, path, ADMIN_ONLY.has(path) ? [jwtAuth, requireAdmin, ...audit(path), ...handlers] : [jwtAuth, ...audit(path), ...handlers]);
    }
  }

  // child websites -> ChoiceMarriage, own site-key authorisation (INTEGRATION_API_ENABLED)
  router.use('/v1/integration', buildIntegrationRouter());

  router.get('/api/public/branding', brandingCtl.publicBranding);
  methodsByPath.set('/api/public/branding', new Set(['GET']));
  for (const [method, path, ...handlers] of BRANDING_ADMIN) {
    const audited = BRANDING_AUDITED.has(path) && method !== 'get' ? [adminAudit(path)] : [];
    register(method, path, [jwtAuth, requireAdmin, brandingCtl.requireSuperAdmin, ...audited, ...handlers]);
  }

  // 405 for known paths with an unsupported method (Lumen MethodNotAllowedHttpException)
  for (const [path, methods] of methodsByPath) {
    router.all(path, (req, res) => {
      res.set('Allow', [...methods].join(', '));
      return send(res, { message: 'Method Not Allowed' }, 405);
    });
  }
  return router;
}

module.exports = { buildRouter, PUBLIC, PROTECTED, PUBLIC_OVERRIDES, ADMIN_ONLY, BRANDING_ADMIN };
