import mongoose from 'mongoose';

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

const { Mixed } = mongoose.Schema.Types;

// One API endpoint, used inside both proposals and contracts.
// request and response are free-form JSON, for example { "amount": "number" }.
export const endpointFields = {
  method: { type: String, enum: HTTP_METHODS, required: true },
  path: { type: String, required: true, maxlength: 200 },
  request: { type: Mixed, default: null },
  response: { type: Mixed, default: null },
};

// minimize: false keeps empty objects, so {} is not lost when saving.
export const endpointSchema = new mongoose.Schema(endpointFields, { _id: false, minimize: false });
