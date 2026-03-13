require('dotenv').config();
const Paystack = require('paystack-api')(process.env.PAYSTACK_SECRET_KEY);
const express = require('express');
const mongoose = require('mongoose');
const app = express();

app.use(express.json());

// Connect to MongoDB
mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log("✅ SUCCESS! GospelGig is connected to MongoDB."))
  .catch(err => console.error("❌ ERROR:", err.message));

// Example User Schema
const UserSchema = new mongoose.Schema({
  netlifyId: String,
  email: String,
  role: String,
  name: String,
  phone: String,
  // Instrumentalist fields
  instrument: String,
  location: String,
  bio: String,
  rate: Number,
  profilePhoto: String,
  availability: [{ date: Date, slots: [String] }], // e.g., slots: ['10:00-11:00']
  // Organizer fields
  companyName: String,
  city: String,
  favorites: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  // Bank info for payouts
  bankCode: String,
  accountNumber: String,
  accountName: String,
  recipientCode: String,
  createdAt: { type: Date, default: Date.now }
});
const User = mongoose.model('User', UserSchema);

// Booking Schema
const BookingSchema = new mongoose.Schema({
  organizerId: String,          // Firebase UID
  instrumentalistId: String,    // Firebase UID
  eventDetails: String,
  amount: Number,
  selectedSlot: String, // e.g., '2023-10-01 10:00-11:00'
  status: { type: String, default: 'pending' }, // pending, paid, confirmed, completed
  createdAt: { type: Date, default: Date.now }
});
const Booking = mongoose.model('Booking', BookingSchema);

// Review Schema
const ReviewSchema = new mongoose.Schema({
  musicianId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewerId: String, // Firebase UID
  rating: Number, // 1-5
  comment: String,
  createdAt: { type: Date, default: Date.now }
});
const Review = mongoose.model('Review', ReviewSchema);

// Endpoint to save new signups
app.post('/api/register-user', async (req, res) => {
  try {
    const newUser = new User({
      netlifyId: req.body.id,
      email: req.body.email,
      role: req.body.role,
      name: req.body.name,
      phone: req.body.phone,
      // Organizer / common
      companyName: req.body.companyName,
      city: req.body.city,
      // Instrumentalist
      instrument: req.body.instrument,
      location: req.body.location,
      bio: req.body.bio,
      rate: req.body.rate,
      profilePhoto: req.body.profilePhoto
    });

    if (req.body.role === 'instrumentalist') {
      newUser.bankCode = req.body.bankCode;
      newUser.accountNumber = req.body.accountNumber;
      newUser.accountName = req.body.accountName;

      // Create Paystack transfer recipient
      const recipient = await Paystack.transfer_recipient.create({
        type: 'nuban',
        name: req.body.accountName,
        account_number: req.body.accountNumber,
        bank_code: req.body.bankCode,
        currency: 'NGN'
      });

      newUser.recipientCode = recipient.data.recipient_code;
    }

    await newUser.save();
    res.status(200).send("User saved successfully");
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to get gigs for instrumentalist
app.get('/api/gigs/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const gigs = await Booking.find({ instrumentalistId: userId });

    // Attach organizer contact info
    const organizerIds = [...new Set(gigs.map(g => g.organizerId))];
    const organizers = await User.find({ netlifyId: { $in: organizerIds } }).select('netlifyId email name');
    const organizerMap = organizers.reduce((acc, org) => {
      acc[org.netlifyId] = { email: org.email, name: org.name };
      return acc;
    }, {});

    const enriched = gigs.map(g => ({
      ...g.toObject(),
      organizer: organizerMap[g.organizerId] || null
    }));

    res.status(200).json(enriched);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to get user by id
app.get('/api/user/:id', async (req, res) => {
  try {
    const user = await User.findOne({ netlifyId: req.params.id });
    if (!user) return res.status(404).send('User not found');
    res.status(200).json({ role: user.role });
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to search instrumentalists
app.get('/api/instrumentalists', async (req, res) => {
  try {
    const { type, location } = req.query;
    const filters = { role: 'instrumentalist' };

    if (type) {
      filters.instrument = { $regex: type, $options: 'i' };
    }
    if (location) {
      filters.location = { $regex: location, $options: 'i' };
    }

    const musicians = await User.find(filters).select('name instrument location rate bio profilePhoto');
    res.status(200).json(musicians);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to get single instrumentalist by id
app.get('/api/instrumentalist/:id', async (req, res) => {
  try {
    const musician = await User.findById(req.params.id).select('name instrument location rate bio profilePhoto');
    if (!musician) return res.status(404).send('Instrumentalist not found');
    res.status(200).json(musician);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to get bookings for organizer
app.get('/api/bookings/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const bookings = await Booking.find({ organizerId: userId });

    // Attach instrumentalist contact info
    const instrumentalistIds = [...new Set(bookings.map(b => b.instrumentalistId))];
    const instrumentalists = await User.find({ netlifyId: { $in: instrumentalistIds } }).select('netlifyId email name');
    const instrumentalistMap = instrumentalists.reduce((acc, inst) => {
      acc[inst.netlifyId] = { email: inst.email, name: inst.name };
      return acc;
    }, {});

    const enriched = bookings.map(b => ({
      ...b.toObject(),
      instrumentalist: instrumentalistMap[b.instrumentalistId] || null
    }));

    res.status(200).json(enriched);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to create booking and initialize payment
app.post('/api/create-booking', async (req, res) => {
  try {
    const { organizerId, instrumentalistId, eventDetails, amount, email, selectedSlot } = req.body;

    const booking = new Booking({
      organizerId,
      instrumentalistId,
      eventDetails,
      amount,
      selectedSlot
    });
    await booking.save();

    // Initialize Paystack transaction
    const transaction = await Paystack.transaction.initialize({
      amount: amount * 100, // in kobo
      email,
      reference: `booking_${booking._id}`,
      callback_url: 'http://localhost:3000/payment-success' // adjust as needed
    });

    res.status(200).json({ bookingId: booking._id, paymentUrl: transaction.data.authorization_url });
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Paystack webhook to verify payment
app.post('/api/paystack-webhook', async (req, res) => {
  try {
    const event = req.body;
    if (event.event === 'charge.success') {
      const reference = event.data.reference;
      const bookingId = reference.replace('booking_', '');
      await Booking.findByIdAndUpdate(bookingId, { status: 'paid' });
    }
    res.status(200).send('OK');
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to confirm attendance and release payment
app.post('/api/confirm-attendance', async (req, res) => {
  try {
    const { bookingId } = req.body;
    const booking = await Booking.findById(bookingId);
    if (!booking || booking.status !== 'paid') {
      return res.status(400).send('Invalid booking');
    }

    const instrumentalist = await User.findOne({ netlifyId: booking.instrumentalistId });
    if (!instrumentalist || !instrumentalist.recipientCode) {
      return res.status(400).send('Instrumentalist payout info not found');
    }

    // Transfer to instrumentalist
    await Paystack.transfer.create({
      source: 'balance',
      amount: booking.amount * 100,
      recipient: instrumentalist.recipientCode,
      reason: `Payment for booking ${bookingId}`
    });

    await Booking.findByIdAndUpdate(bookingId, { status: 'completed' });
    res.status(200).send('Payment released');
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to get reviews for a musician
app.get('/api/reviews/:musicianId', async (req, res) => {
  try {
    const reviews = await Review.find({ musicianId: req.params.musicianId }).populate('musicianId', 'name');
    res.status(200).json(reviews);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to add a review
app.post('/api/reviews', async (req, res) => {
  try {
    const { musicianId, reviewerId, rating, comment } = req.body;
    const review = new Review({ musicianId, reviewerId, rating, comment });
    await review.save();
    res.status(200).send('Review added');
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to get favorites for organizer
app.get('/api/favorites/:userId', async (req, res) => {
  try {
    const user = await User.findOne({ netlifyId: req.params.userId }).populate('favorites', 'name instrument location rate bio profilePhoto');
    if (!user) return res.status(404).send('User not found');
    res.status(200).json(user.favorites);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to add to favorites
app.post('/api/favorites/:musicianId', async (req, res) => {
  try {
    const { userId } = req.body;
    const user = await User.findOne({ netlifyId: userId });
    if (!user) return res.status(404).send('User not found');
    if (!user.favorites.includes(req.params.musicianId)) {
      user.favorites.push(req.params.musicianId);
      await user.save();
    }
    res.status(200).send('Added to favorites');
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to remove from favorites
app.delete('/api/favorites/:musicianId', async (req, res) => {
  try {
    const { userId } = req.body;
    const user = await User.findOne({ netlifyId: userId });
    if (!user) return res.status(404).send('User not found');
    user.favorites = user.favorites.filter(id => id.toString() !== req.params.musicianId);
    await user.save();
    res.status(200).send('Removed from favorites');
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to get availability for musician
app.get('/api/availability/:musicianId', async (req, res) => {
  try {
    const user = await User.findById(req.params.musicianId).select('availability');
    if (!user) return res.status(404).send('Musician not found');
    res.status(200).json(user.availability);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Endpoint to set availability
app.post('/api/availability', async (req, res) => {
  try {
    const { musicianId, availability } = req.body;
    await User.findByIdAndUpdate(musicianId, { availability });
    res.status(200).send('Availability updated');
  } catch (err) {
    res.status(500).send(err.message);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
