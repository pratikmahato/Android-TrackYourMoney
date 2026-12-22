const { withEntitlementsPlist } = require('expo/config-plugins');

// Reminders are local notifications, which don't need the push entitlement.
// Dropping it lets the app be signed with a free (personal) Apple team.
module.exports = function withoutPushEntitlement(config) {
  return withEntitlementsPlist(config, (config) => {
    delete config.modResults['aps-environment'];
    return config;
  });
};
