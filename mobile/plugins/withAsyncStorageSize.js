const { withGradleProperties } = require('expo/config-plugins');

// AsyncStorage's Android default is 6 MB, about 40 songs; writes past it fail and edits would be lost.
module.exports = (config) =>
  withGradleProperties(config, (c) => {
    const key = 'AsyncStorage_db_size_in_MB';
    c.modResults = c.modResults.filter((p) => p.key !== key);
    c.modResults.push({ type: 'property', key, value: '100' });
    return c;
  });
