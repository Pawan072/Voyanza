const Listing = require("../models/listing.js");
const axios = require("axios");




module.exports.index = async(req, res)=>{
    const allListing = await Listing.find({});
    res.render("listings/index.ejs", {allListing});
};

module.exports.renderNewForm = (req, res)=>{ // square brackets replace by curly brackets
    res.render("listings/addnewuser.ejs");
};

module.exports.showListing = async (req, res)=>{
    let{id}= req.params;
    const listing = await Listing.findById(id).populate({path: "reviews", populate:{path: "author"}}).populate("owner");
    if(!listing){
        req.flash("error", "listing you requested for does not exits!");
        res.redirect("/listings");
    }else{
        // console.log(listing);
        res.render("listings/show.ejs",{listing});
    }

};

module.exports.createListing = async (req, res, next)=>{
    let url = req.file.path;
    let filename = req.file.filename;
    let listing = req.body.listing;
    const newListing = new Listing (listing);
    newListing.owner = req.user._id;
    newListing.image = {url, filename};
    await newListing.save();
    console.log(newListing);
    req.flash("success", "New listing was successfully added!");
    res.redirect("/listings");
};

module.exports.createListing =  async (req,res)=>{
 //Create Route


    // const response = await axios.get("https://nominatim.openstreetmap.org/search", {
    //     params: {
    //         q: req.body.listing.location,
    //         format: "json",
    //         limit: 1,
    //     },
    // });
    
    const response = await axios.get(
      "https://nominatim.openstreetmap.org/search",
      {
        params: {
          q: req.body.listing.location,
          format: "json",
          limit: 1,
        },
        headers: {
          "User-Agent": "Wanderlust-App/1.0 (mp8795116@gmail.com)"
        },
        timeout: 5000
      }
    );
    
    if (!response.data || response.data.length === 0) {
        throw new ExpressError(400, "Invalid location. Please try another place.");
    }


    let url = req.file.path; //need for cloudinary
    let filename = req.file.filename; //need for cloudinary

    const newListing = new Listing(req.body.listing); //abstact all the details
    newListing.owner = req.user._id;
    newListing.image = {url, filename};
    
    //but Mongoose GeoJion needs first longitude then latitude (opssite).
    newListing.geometry = {
        type : "Point",
        coordinates: [
            parseFloat(response.data[0].lon),
            parseFloat(response.data[0].lat)
        ]
    };

    let saveListing = await newListing.save();
    console.log(saveListing);
    req.flash("success","New Listings Created !");
    res.redirect("/listings");

};




module.exports.renderEditForm = async (req, res)=>{
    let {id} = req.params;
    const listing = await Listing.findById(id);
    if(!listing){
        req.flash("error", "listing you requested for does not exits!");
        res.redirect("/listings");
    }
    let originalImageUrl = listing.image.url;
    originalImageUrl = originalImageUrl.replace("/upload/", "/upload/w_250/")
    res.render("listings/edit.ejs", {listing, originalImageUrl});
    
};

function cleanLocationQuery(loc = "", country = "") {
    let text = `${loc} ${country}`
        .toLowerCase()
        .replace(/hariyana/g, "haryana")
        .replace(/gurgaon/g, "gurugram")
        .replace(/[^a-z0-9,\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const parts = text.split(/[\s,]+/).filter(Boolean);
    return [...new Set(parts)].join(" ");
}

async function geocodeFromPhoton(query) {
    try {
        const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=1`;
        const res = await fetch(url);
        if (!res.ok) return null;
        const data = await res.json();
        const feature = data?.features?.[0];
        const coords = feature?.geometry?.coordinates; // [lon, lat]
        if (Array.isArray(coords) && coords.length === 2) {
            return {
                lon: Number(coords[0]),
                lat: Number(coords[1])
            };
        }
        return null;
    } catch (err) {
        console.error("Photon error:", err.message);
        return null;
    }
}

async function geocodeFromOpenMeteo(query) {
    try {
        // City/place ka pehla main part le kar search
        const cityName = query.split(" ")[0];
        if (!cityName) return null;
        const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityName)}&count=1&language=en&format=json`;
        const res = await fetch(url);
        if (!res.ok) return null;
        const data = await res.json();
        const place = data?.results?.[0];
        if (place && typeof place.latitude === "number" && typeof place.longitude === "number") {
            return {
                lat: place.latitude,
                lon: place.longitude
            };
        }
        return null;
    } catch (err) {
        console.error("Open-Meteo error:", err.message);
        return null;
    }
}

async function geocodeAddress(query) {
    // 1. Pehle Photon try karein
    let coords = await geocodeFromPhoton(query);
    if (coords) return coords;

    // 2. Phir Open-Meteo try karein
    coords = await geocodeFromOpenMeteo(query);
    if (coords) return coords;

    // 3. Last fallback: Nominatim
    try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`;
        const res = await fetch(url, {
            headers: {
                "User-Agent": "VoyanzaListingApp/1.0"
            }
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
            return {
                lat: parseFloat(data[0].lat),
                lon: parseFloat(data[0].lon)
            };
        }
    } catch (err) {
        console.error("Nominatim error:", err.message);
    }

    return null;
}

module.exports.updateListing = async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findByIdAndUpdate(
        id,
        { ...req.body.listing },
        { new: true, runValidators: true }
    );

    if (!listing) {
        req.flash("error", "Listing not found!");
        return res.redirect("/listings");
    }

    if (req.body.listing && (req.body.listing.location || req.body.listing.country)) {
        const primaryQuery = cleanLocationQuery(listing.location, listing.country);
        const fallbackQuery = cleanLocationQuery(listing.location, "");

        let coords = await geocodeAddress(primaryQuery);
        if (!coords && fallbackQuery && fallbackQuery !== primaryQuery) {
            coords = await geocodeAddress(fallbackQuery);
        }

        if (coords) {
            listing.geometry = {
                type: "Point",
                coordinates: [coords.lon, coords.lat]
            };
            listing.markModified("geometry");
            console.log("New geometry set [lon, lat]:", listing.geometry.coordinates);
        } else {
            console.log("Geocoding failed for:", primaryQuery, "| fallback:", fallbackQuery);
            req.flash("error", "Could not pinpoint exact map coordinates for this address.");
        }
    }

    if (typeof req.file !== "undefined") {
        listing.image = {
            url: req.file.path,
            filename: req.file.filename
        };
    }

    await listing.save();
    req.flash("success", "Listing Updated!");
    res.redirect(`/listings/${id}`);
};

// module.exports.updateListing = async (req, res)=>{
//     let{id} = req.params;
//     let listing = await Listing.findByIdAndUpdate(id, {...req.body.listing});   
//     if(typeof req.file !== "undefined"){
//         let url = req.file.path;
//         let filename = req.file.filename;
//         listing.image = {url, filename};
//         await listing.save();
//     }
    
//     req.flash("success", "listing was Updated successfully!");
//     res.redirect(`/listings/${id}`);
// };

module.exports.destroyListing = async (req, res)=>{
    let{id}= req.params;
    let deltedListing = await Listing.findByIdAndDelete(id);
    console.log(deltedListing);
    req.flash("success", "listing was deleted successfully");
    res.redirect("/listings");
};

