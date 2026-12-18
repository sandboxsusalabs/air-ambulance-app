module.exports = {
  positionValidityHours: 12,
  maxUploadBytes: 3 * 1024 * 1024,
  allowedDocumentTypes: ['operating_permit', 'insurance', 'airworthiness', 'medical_crew_credential', 'other'],
  requiredOperatorDocuments: ['operating_permit', 'insurance'],
  requiredAircraftDocuments: ['insurance', 'airworthiness'],
  expiryAlertDays: [30, 7, 0],
  maxRequestsPerMinute: 20,
};
