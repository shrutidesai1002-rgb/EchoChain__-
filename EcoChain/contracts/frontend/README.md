# EcoChain frontend

The project is a static HTML/CSS/JavaScript frontend with a Solidity contract. The contract is the only persistent application store; this repository does not contain an API server, database, image-storage service, or AI waste classifier.

## Run locally

From this directory, serve the frontend with:

```powershell
python -m http.server 5500
```

Open <http://localhost:5500>. The page loads ethers.js 6.13.5 from jsDelivr and requires MetaMask on Ethereum Sepolia to read contract records or submit transactions.

## Contract version and deployment

`EcoChain.sol` is v3. It adds citizen descriptions, `Other` material descriptions, collector-verified categories and measured weights, a persistent reward ledger, category aggregates, and optional owner-configured CO2 estimate factors. The CO2 factors and the `Other` reward rate default to zero. The original six reward rates are retained from the existing contract source.

The address in `contract-abi.js` is the existing pre-v3 Sepolia deployment. The frontend detects the missing `version()` method and permits compatible reads, but disables v3 submissions and detailed collector verification. **Deploy the v3 contract and replace `ECOCHAIN_ADDRESS` with its address before enabling writes.** Contract changes are not applied to an already deployed address. Existing records remain at the old address and are not migrated automatically.

## Verification and evidence limitations

- Collector review is manual. There is no image-classification model, so the UI explicitly reports AI classification and confidence as unavailable.
- Citizen and collector descriptions, the estimated weight, the verified category, and the verified weight are stored on-chain by v3.
- The selected evidence photo is hashed in the browser. The contract stores the hash, not the photo; this repository has no photo upload/storage service.
- The v3 completion transaction records the collector's measured weight and verified type and awards points once. Rejected or already completed requests cannot earn a second reward.
- Redemption records its contract event/ledger entry, but no reward fulfillment catalog or external redemption service is integrated.
- CO2 totals are estimates only. They remain unavailable until the owner configures category factors. Updating a factor affects future completions, not historical records.
- Request lists read the latest 200 records to avoid unbounded RPC calls. Contract aggregate totals remain complete; the UI marks when list/chart data is partial.
