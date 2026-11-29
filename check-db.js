const mongoose = require('mongoose');

mongoose.connect('mongodb://localhost:27017/tcg_management')
  .then(async () => {
    console.log('Connected to MongoDB');
    
    const collections = await mongoose.connection.db.listCollections().toArray();
    console.log('All collections:');
    collections.forEach(col => {
      console.log('  -', col.name);
    });
    
    // Check userinventories
    const userInvCollection = mongoose.connection.collection('userinventories');
    const userInvItems = await userInvCollection.find({}).limit(5).toArray();
    console.log(`\nFound ${userInvItems.length} items in userinventories`);
    
    if (userInvItems.length > 0) {
      console.log('Sample user inventory item:', JSON.stringify(userInvItems[0], null, 2));
    }
    
    // Check inventoryitems again but without any filters
    const invCollection = mongoose.connection.collection('inventoryitems');
    const allItems = await invCollection.find({}).limit(10).toArray();
    console.log(`\nFound ${allItems.length} items in inventoryitems`);
    
    if (allItems.length > 0) {
      allItems.slice(0, 3).forEach((item, index) => {
        console.log(`\nItem ${index + 1}:`);
        console.log('  Name:', item.itemName);
        console.log('  Color Identity:', item.colorIdentity);
        console.log('  Is Template:', item.isTemplate);
      });
    }
    
    await mongoose.disconnect();
  })
  .catch(err => {
    console.error('Error:', err);
    process.exit(1);
  });
