
import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  provider: {
    type: String,
    required: true,
    default: 'tenrai',
    trim: true,
    lowercase: true,
  },
  providerId: {
    type: String,
    required: true,
    trim: true,
  },
  malId: {
    type: Number,
    default: null,
  },
  rating: {
    type: Number,
    required: true,
    min: 1,
    max: 10,
  },
  body: {
    type: String,
    required: true,
    trim: true,
  },
  likes: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  }],
}, { timestamps: true });

reviewSchema.index(
  { userId: 1, provider: 1, providerId: 1 },
  { unique: true },
);

export default mongoose.model('Review', reviewSchema);
