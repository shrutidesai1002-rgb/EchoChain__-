// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title EcoChain
/// @notice On-chain waste submissions, collector verification and reward ledger.
/// @dev Deploy this version to enable descriptions, custom materials and verified weights.
contract EcoChain {
    address public owner;

    enum WasteType { Plastic, Paper, Metal, Glass, E_Waste, Organic, Other }
    enum Status { Pending, Completed, Rejected }

    struct WasteRequest {
        uint256 id;
        address citizen;
        WasteType wasteType;
        uint256 quantityGrams;
        bytes32 evidenceHash;
        Status status;
        uint256 pointsAwarded;
        uint8 qualityScore;
        uint256 submittedAt;
        uint256 verifiedAt;
        string rejectionReason;
        string description;
        WasteType verifiedWasteType;
        string verifiedDescription;
        uint256 verifiedQuantityGrams;
    }

    struct RewardTransaction {
        uint256 requestId;
        int256 pointsDelta;
        string rewardCode;
        uint256 timestamp;
    }

    uint256 public requestCount;
    uint256 public totalWasteGrams;
    uint256 public totalPointsIssued;
    uint256 public totalPointsRedeemed;
    uint256 public totalCO2SavedGrams;
    uint256 public totalCompletedCollections;
    uint256 public totalCitizenCount;
    uint256 public totalCollectorCount;

    mapping(address => bool) public collectors;
    mapping(address => uint256) public citizenPoints;
    mapping(address => uint256) public approvedSubmissions;
    mapping(address => uint256) public citizenWasteGrams;
    mapping(address => uint256) public citizenCO2SavedGrams;
    mapping(address => bool) private hasSubmitted;
    mapping(uint256 => WasteRequest) public requests;
    mapping(bytes32 => bool) public usedEvidence;
    mapping(WasteType => uint256) public rewardRate;
    /// @notice Optional owner-configured estimated CO2 grams avoided per kg.
    /// @dev Defaults to zero: no environmental factor is assumed by this contract.
    mapping(WasteType => uint256) public co2Factor;
    mapping(WasteType => uint256) public wasteGramsByType;
    mapping(address => RewardTransaction[]) private rewardTransactions;

    event CollectorUpdated(address collector, bool authorized);
    event WasteSubmitted(uint256 indexed requestId, address indexed citizen, WasteType wasteType, uint256 quantityGrams, bytes32 evidenceHash);
    event WasteDescriptionSubmitted(uint256 indexed requestId, string description);
    event WasteVerified(uint256 indexed requestId, address indexed collector, uint256 pointsAwarded, uint8 qualityScore);
    event WasteDetailsVerified(uint256 indexed requestId, WasteType verifiedWasteType, string verifiedDescription, uint256 verifiedQuantityGrams);
    event WasteRejected(uint256 indexed requestId, address indexed collector, string reason);
    event RewardsRedeemed(address indexed citizen, uint256 points, string rewardCode);
    event RewardRateUpdated(WasteType wasteType, uint256 newRate);
    event CO2FactorUpdated(WasteType wasteType, uint256 gramsPerKg);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner can perform this action");
        _;
    }

    modifier onlyCollector() {
        require(collectors[msg.sender], "Only authorized collectors");
        _;
    }

    constructor() {
        owner = msg.sender;
        // Preserve the rates already configured by the project for its six original types.
        rewardRate[WasteType.Plastic] = 10;
        rewardRate[WasteType.Paper] = 5;
        rewardRate[WasteType.Metal] = 15;
        rewardRate[WasteType.Glass] = 8;
        rewardRate[WasteType.E_Waste] = 25;
        rewardRate[WasteType.Organic] = 4;
        // CO2 factors and the new Other rate intentionally remain unset (zero).
    }

    function version() external pure returns (uint256) { return 3; }

    function setCollector(address collector, bool authorized) external onlyOwner {
        require(collector != address(0), "Invalid collector address");
        bool wasAuthorized = collectors[collector];
        if (wasAuthorized != authorized) {
            if (authorized) totalCollectorCount++;
            else totalCollectorCount--;
            collectors[collector] = authorized;
        }
        emit CollectorUpdated(collector, authorized);
    }

    function setRewardRate(WasteType wasteType, uint256 newRate) external onlyOwner {
        require(newRate > 0, "Rate must be greater than zero");
        rewardRate[wasteType] = newRate;
        emit RewardRateUpdated(wasteType, newRate);
    }

    function setCO2Factor(WasteType wasteType, uint256 gramsPerKg) external onlyOwner {
        co2Factor[wasteType] = gramsPerKg;
        emit CO2FactorUpdated(wasteType, gramsPerKg);
    }

    /// @notice Backward-compatible submission for the original six categories.
    function submitWaste(WasteType wasteType, uint256 quantityGrams, bytes32 evidenceHash) external returns (uint256) {
        require(wasteType != WasteType.Other, "Other requires a material description");
        return _submitWaste(wasteType, quantityGrams, evidenceHash, "");
    }

    /// @notice Submit a declared category, estimate, evidence hash and citizen description.
    function submitWasteWithDescription(WasteType wasteType, uint256 quantityGrams, bytes32 evidenceHash, string calldata description) external returns (uint256) {
        require(bytes(description).length <= 500, "Description too long");
        if (wasteType == WasteType.Other) require(bytes(description).length > 0, "Describe the waste material");
        return _submitWaste(wasteType, quantityGrams, evidenceHash, description);
    }

    function _submitWaste(WasteType wasteType, uint256 quantityGrams, bytes32 evidenceHash, string memory description) internal returns (uint256) {
        require(quantityGrams > 0, "Quantity must be greater than zero");
        require(evidenceHash != bytes32(0), "Evidence hash required");
        require(!usedEvidence[evidenceHash], "Duplicate recycling proof");
        usedEvidence[evidenceHash] = true;
        if (!hasSubmitted[msg.sender]) {
            hasSubmitted[msg.sender] = true;
            totalCitizenCount++;
        }

        uint256 id = ++requestCount;
        requests[id] = WasteRequest({
            id: id,
            citizen: msg.sender,
            wasteType: wasteType,
            quantityGrams: quantityGrams,
            evidenceHash: evidenceHash,
            status: Status.Pending,
            pointsAwarded: 0,
            qualityScore: 0,
            submittedAt: block.timestamp,
            verifiedAt: 0,
            rejectionReason: "",
            description: description,
            verifiedWasteType: wasteType,
            verifiedDescription: "",
            verifiedQuantityGrams: 0
        });
        emit WasteSubmitted(id, msg.sender, wasteType, quantityGrams, evidenceHash);
        emit WasteDescriptionSubmitted(id, description);
        return id;
    }

    /// @notice Legacy verification is deliberately disabled on v3; verified weight is required.
    function verifyWaste(uint256, uint8) external pure {
        revert("Verified weight required; use verifyWasteDetailed");
    }

    /// @notice Physically verified category, material description, weight and manual quality score.
    /// @dev This is collector review, not AI classification or an AI confidence score.
    function verifyWasteDetailed(uint256 requestId, WasteType verifiedWasteType, uint256 verifiedQuantityGrams, string calldata verifiedDescription, uint8 qualityScore) external onlyCollector {
        require(requestId > 0 && requestId <= requestCount, "Invalid request ID");
        require(verifiedQuantityGrams > 0, "Verified weight must be greater than zero");
        require(qualityScore >= 1 && qualityScore <= 100, "Quality must be between 1 and 100");
        require(bytes(verifiedDescription).length <= 500, "Description too long");
        if (verifiedWasteType == WasteType.Other) require(bytes(verifiedDescription).length > 0, "Describe verified material");

        WasteRequest storage request = requests[requestId];
        require(request.status == Status.Pending, "Request already processed");
        uint256 rate = rewardRate[verifiedWasteType];
        require(rate > 0, "Reward rate is not configured for this category");
        uint256 points = (verifiedQuantityGrams * rate * qualityScore) / 100000;
        uint256 newCount = approvedSubmissions[request.citizen] + 1;
        if (newCount % 5 == 0) points += 25;

        request.status = Status.Completed;
        request.pointsAwarded = points;
        request.qualityScore = qualityScore;
        request.verifiedAt = block.timestamp;
        request.verifiedWasteType = verifiedWasteType;
        request.verifiedDescription = verifiedDescription;
        request.verifiedQuantityGrams = verifiedQuantityGrams;

        approvedSubmissions[request.citizen] = newCount;
        citizenPoints[request.citizen] += points;
        citizenWasteGrams[request.citizen] += verifiedQuantityGrams;
        totalPointsIssued += points;
        totalWasteGrams += verifiedQuantityGrams;
        totalCompletedCollections++;
        wasteGramsByType[verifiedWasteType] += verifiedQuantityGrams;

        uint256 factor = co2Factor[verifiedWasteType];
        if (factor > 0) {
            uint256 estimatedCO2 = (verifiedQuantityGrams * factor) / 1000;
            totalCO2SavedGrams += estimatedCO2;
            citizenCO2SavedGrams[request.citizen] += estimatedCO2;
        }
        rewardTransactions[request.citizen].push(RewardTransaction(requestId, int256(points), "", block.timestamp));

        emit WasteVerified(requestId, msg.sender, points, qualityScore);
        emit WasteDetailsVerified(requestId, verifiedWasteType, verifiedDescription, verifiedQuantityGrams);
    }

    function rejectWaste(uint256 requestId, string calldata reason) external onlyCollector {
        require(requestId > 0 && requestId <= requestCount, "Invalid request ID");
        require(bytes(reason).length > 0, "Reason required");
        WasteRequest storage request = requests[requestId];
        require(request.status == Status.Pending, "Request already processed");
        request.status = Status.Rejected;
        request.rejectionReason = reason;
        request.verifiedAt = block.timestamp;
        emit WasteRejected(requestId, msg.sender, reason);
    }

    function redeemRewards(uint256 points, string calldata rewardCode) external {
        require(points > 0, "Points must be greater than zero");
        require(citizenPoints[msg.sender] >= points, "Insufficient reward points");
        require(bytes(rewardCode).length > 0, "Reward code required");
        citizenPoints[msg.sender] -= points;
        totalPointsRedeemed += points;
        rewardTransactions[msg.sender].push(RewardTransaction(0, -int256(points), rewardCode, block.timestamp));
        emit RewardsRedeemed(msg.sender, points, rewardCode);
    }

    /// @notice Original tuple getter retained for existing frontend integrations.
    function getRequest(uint256 requestId) external view returns (uint256 id, address citizen, WasteType wasteType, uint256 quantityGrams, bytes32 evidenceHash, Status status, uint256 pointsAwarded, uint8 qualityScore, uint256 submittedAt, uint256 verifiedAt, string memory rejectionReason) {
        require(requestId > 0 && requestId <= requestCount, "Invalid request ID");
        WasteRequest storage r = requests[requestId];
        return (r.id, r.citizen, r.wasteType, r.quantityGrams, r.evidenceHash, r.status, r.pointsAwarded, r.qualityScore, r.submittedAt, r.verifiedAt, r.rejectionReason);
    }

    function getRequestDetails(uint256 requestId) external view returns (WasteRequest memory) {
        require(requestId > 0 && requestId <= requestCount, "Invalid request ID");
        return requests[requestId];
    }

    function getCitizenStats(address citizen) external view returns (uint256 points, uint256 approvedCount) {
        return (citizenPoints[citizen], approvedSubmissions[citizen]);
    }

    function getRewardTransactions(address citizen) external view returns (RewardTransaction[] memory) {
        return rewardTransactions[citizen];
    }

    function rewardTransactionCount(address citizen) external view returns (uint256) {
        return rewardTransactions[citizen].length;
    }

    function getRewardTransaction(address citizen, uint256 index) external view returns (RewardTransaction memory) {
        require(index < rewardTransactions[citizen].length, "Invalid reward transaction index");
        return rewardTransactions[citizen][index];
    }

    function isEvidenceUsed(bytes32 evidenceHash) external view returns (bool) {
        return usedEvidence[evidenceHash];
    }
}
