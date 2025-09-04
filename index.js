require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const Joi = require('joi');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 5000;

// DB pool
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'school_mgmt',
  port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// ✅ DB connection test
pool.getConnection()
  .then(conn => {
    console.log("✅ MySQL connected successfully!");
    conn.release();
  })
  .catch(err => {
    console.error("❌ MySQL connection failed:", err.message);
  });

// Validation schema for addSchool
const addSchoolSchema = Joi.object({
  name: Joi.string().trim().min(1).max(255).required(),
  address: Joi.string().trim().min(1).max(500).required(),
  latitude: Joi.number().min(-90).max(90).required(),
  longitude: Joi.number().min(-180).max(180).required()
});

// Haversine distance (km)
function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  function toRad(deg) { return (deg * Math.PI) / 180; }
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Health check
app.get('/', (req, res) => res.json({ success: true, message: 'School API running' }));

// Add school
app.post('/api/addSchool', async (req, res) => {
  try {
    const { error, value } = addSchoolSchema.validate(req.body);
    if (error) return res.status(400).json({ success: false, message: error.details[0].message });

    const { name, address, latitude, longitude } = value;

    const [result] = await pool.execute(
      'INSERT INTO schools (name, address, latitude, longitude) VALUES (?, ?, ?, ?)',
      [name, address, latitude, longitude]
    );

    return res.status(201).json({
      success: true,
      message: 'School added successfully',
      data: { id: result.insertId, name, address, latitude, longitude }
    });
  } catch (err) {
    console.error('Error /api/addSchool:', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

// List schools sorted by proximity
app.get('/api/listSchools', async (req, res) => {
  try {
    const userLat = parseFloat(req.query.latitude);
    const userLon = parseFloat(req.query.longitude);

    if (Number.isNaN(userLat) || Number.isNaN(userLon)) {
      return res.status(400).json({ success: false, message: 'Invalid or missing latitude/longitude query params' });
    }

    const [rows] = await pool.query('SELECT id, name, address, latitude, longitude, created_at FROM schools');

    const enriched = rows.map(s => {
      const distanceKm = haversineDistanceKm(userLat, userLon, Number(s.latitude), Number(s.longitude));
      return {
        id: s.id,
        name: s.name,
        address: s.address,
        latitude: Number(s.latitude),
        longitude: Number(s.longitude),
        distance_km: Number(distanceKm.toFixed(4)),
        created_at: s.created_at
      };
    });

    enriched.sort((a, b) => a.distance_km - b.distance_km);

    return res.json({ success: true, count: enriched.length, data: enriched });
  } catch (err) {
    console.error('Error /api/listSchools:', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
