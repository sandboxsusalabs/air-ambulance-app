function customerFareView(record) {
  return {
    airFare: { label: 'Consolidated air fare', amount: record.customerAirFare },
    addOns: record.addOns,
    taxes: record.taxes,
    total: record.customerTotal,
    timestamp: record.timestamp || record.createdAt,
    status: record.status || 'estimate',
    assumptions: record.assumptions || ['Indicative estimate based on aircraft rate card and selected assumptions.', 'GST rate to be confirmed by finance.'],
  };
}
module.exports = { customerFareView };
