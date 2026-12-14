const express = require('express');

const controller = require('../controllers/extras');

const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
const customerOnly = [authenticate, requireRole('CUSTOMER')];

// FR-25: Wishlist
router.get('/wishlist', ...customerOnly, controller.getWishlist);

router.post('/wishlist/:productId', ...customerOnly, controller.postWishlistByProductId);

router.delete('/wishlist/:productId', ...customerOnly, controller.deleteWishlistByProductId);

// FR-26: Order Notifications
router.get('/notifications', ...customerOnly, controller.getNotifications);

router.patch('/notifications/:id/read', ...customerOnly, controller.patchNotificationsByIdRead);

module.exports = router;
